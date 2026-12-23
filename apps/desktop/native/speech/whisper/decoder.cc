#include "decoder.h"
#include "audio-input.h"
#include "level.h"
#include "process.h"
#include <whisper.h>
#include <algorithm>
#include <cstdio>
#include <memory>

using Clock = std::chrono::steady_clock;

static long long Milliseconds(Clock::duration duration) {
  return std::chrono::duration_cast<std::chrono::milliseconds>(duration).count();
}

Decoder::Decoder(DecoderOptions options, std::function<void(const std::string&)> on_text)
    : options_(std::move(options)), on_text_(std::move(on_text)), worker_([this] { state_.store(Run()); }) {}

Decoder::~Decoder() {
  cancelled_.store(true);
  Finish();
  worker_.join();
}

void Decoder::Pause(std::vector<float> samples) {
  {
    std::lock_guard lock(mutex_);
    paused_ = std::move(samples);
  }
  changed_.notify_one();
}

void Decoder::Resume() {
  std::lock_guard lock(mutex_);
  paused_.clear();
  if (ahead_) resumed_.store(true);
}

void Decoder::Add(Phrase phrase) {
  {
    std::lock_guard lock(mutex_);
    paused_.clear(); // it was a pause of this phrase
    phrases_.push_back(std::move(phrase));
  }
  changed_.notify_one();
}

void Decoder::Finish() {
  {
    std::lock_guard lock(mutex_);
    finished_ = true;
  }
  changed_.notify_one();
}

std::optional<std::string> Decoder::Decode(whisper_context* context, std::vector<float> samples,
                                          const std::string& before) {
  const auto started = Clock::now();
  const int count = static_cast<int>(samples.size());
  Amplify(samples, GainFor(Peak(samples)));
  whisper_full_params options = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
  options.language = options_.language.c_str();
  options.n_threads = options_.threads;
  options.no_context = true;
  options.no_timestamps = true;
  options.single_segment = true;
  options.suppress_nst = true;
  options.print_progress = false;
  options.initial_prompt = before.c_str(); // a phrase alone lacks the sentence it belongs to
  // One pass: a second one at a higher temperature doubles the wait. The bound ends a phrase that repeats itself.
  options.temperature_inc = 0.0f;
  options.greedy.best_of = 1;
  options.max_tokens = 32 + 12 * count / kSampleRate;
  // Whisper pads every phrase to 30 s, and most of the time goes into that silence. One unit is 20 ms. On 96 recordings
  // a margin of 192 has 6.5% wrong characters like 256 (6.6%) and is 8% faster; a margin of 128 has 8.0%.
  options.audio_ctx = std::min(count / (kSampleRate / 50) + 192, 1500);
  options.abort_callback = [](void* self) {
    const auto* decoder = static_cast<Decoder*>(self);
    return decoder->cancelled_.load() || decoder->resumed_.load();
  };
  options.abort_callback_user_data = this;
  whisper_reset_timings(context);
  const long long processor = ProcessorMs();
  if (options_.urgent) SetUrgent(true);
  const bool failed = whisper_full(context, options, samples.data(), count) != 0;
  if (options_.urgent) SetUrgent(false);
  if (resumed_.load()) std::fprintf(stderr, "timing dropped_ms=%lld\n", Milliseconds(Clock::now() - started));
  if (failed || cancelled_.load() || resumed_.load()) return std::nullopt;
  std::fprintf(stderr, "timing phrase_ms=%d decode_ms=%lld\n", count / (kSampleRate / 1000),
               Milliseconds(Clock::now() - started));
  const std::unique_ptr<whisper_timings> parts(whisper_get_timings(context));
  std::fprintf(stderr, "timing processor_ms=%lld encode_part=%d word_part=%d prompt_part=%d\n", ProcessorMs() - processor,
               static_cast<int>(parts->encode_ms), static_cast<int>(parts->decode_ms * 10), static_cast<int>(parts->prompt_ms * 1000));
  std::string text;
  for (int i = 0; i < whisper_full_n_segments(context); i++) text += whisper_full_get_segment_text(context, i);
  return text;
}

Decoder::State Decoder::Run() {
  const auto loading = Clock::now();
  whisper_context_params context_options = whisper_context_default_params();
  context_options.use_gpu = false;
  const std::unique_ptr<whisper_context, decltype(&whisper_free)> context(
      whisper_init_from_file_with_params(options_.model.c_str(), context_options), whisper_free);
  if (!context) return State::kFailed;
  std::fprintf(stderr, "timing load_ms=%lld\n", Milliseconds(Clock::now() - loading));

  std::string words; // all so far
  std::optional<std::string> ahead; // the words of a pause, and of the phrase if it is `ahead_size` long when it ends
  size_t ahead_size = 0;
  while (true) {
    Phrase phrase;
    bool ended;
    {
      std::unique_lock lock(mutex_);
      changed_.wait(lock, [this] { return finished_ || !phrases_.empty() || !paused_.empty(); });
      ended = !phrases_.empty();
      if (cancelled_.load() || (!ended && finished_)) return State::kDone;
      if (ended) {
        phrase = std::move(phrases_.front());
        phrases_.pop_front();
      } else {
        phrase.samples = std::move(paused_);
        paused_.clear();
      }
      ahead_ = !ended;
      resumed_.store(false);
    }
    if (!ended || !ahead || ahead_size != phrase.samples.size()) {
      ahead_size = phrase.samples.size();
      ahead = Decode(context.get(), std::move(phrase.samples), words);
      if (cancelled_.load()) return State::kDone;
      if (!ahead && !resumed_.load()) return State::kFailed;
    }
    if (!ended) continue;
    words += *ahead;
    on_text_(*ahead);
    ahead.reset();
    std::fprintf(stderr, "timing text_after_speech_ms=%lld\n", Milliseconds(Clock::now() - phrase.spoken));
  }
}
