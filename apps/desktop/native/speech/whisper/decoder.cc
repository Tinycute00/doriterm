#include "decoder.h"
#include "audio-input.h"
#include "level.h"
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

void Decoder::Add(Phrase phrase) {
  {
    std::lock_guard lock(mutex_);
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

Decoder::State Decoder::Run() {
  const auto loading = Clock::now();
  whisper_context_params context_options = whisper_context_default_params();
  context_options.use_gpu = false;
  const std::unique_ptr<whisper_context, decltype(&whisper_free)> context(
      whisper_init_from_file_with_params(options_.model.c_str(), context_options), whisper_free);
  if (!context) return State::kFailed;
  std::fprintf(stderr, "timing load_ms=%lld\n", Milliseconds(Clock::now() - loading));

  while (true) {
    Phrase phrase;
    {
      std::unique_lock lock(mutex_);
      changed_.wait(lock, [this] { return finished_ || !phrases_.empty(); });
      if (cancelled_.load() || phrases_.empty()) return State::kDone;
      phrase = std::move(phrases_.front());
      phrases_.pop_front();
    }
    const auto started = Clock::now();
    const int count = static_cast<int>(phrase.samples.size());
    Amplify(phrase.samples, GainFor(Peak(phrase.samples)));
    whisper_full_params options = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    options.language = options_.language.c_str();
    options.n_threads = options_.threads;
    options.no_context = true;
    options.no_timestamps = true;
    options.suppress_nst = true;
    options.print_progress = false;
    // One pass: a second one at a higher temperature doubles the wait. The bound ends a phrase that repeats itself.
    options.temperature_inc = 0.0f;
    options.max_tokens = 32 + 12 * count / kSampleRate;
    // Whisper pads every phrase to 30 s, and most of the time goes into that silence. One unit is 20 ms. On 96 recordings
    // a margin of 256 costs 0.2 points of wrong characters against the full 1500; a margin of 64 doubles them.
    options.audio_ctx = std::min(count / (kSampleRate / 50) + 256, 1500);
    options.abort_callback = [](void* cancelled) { return static_cast<std::atomic<bool>*>(cancelled)->load(); };
    options.abort_callback_user_data = &cancelled_;
    const int result = whisper_full(context.get(), options, phrase.samples.data(), count);
    if (cancelled_.load()) return State::kDone;
    if (result != 0) return State::kFailed;
    std::string text;
    for (int i = 0; i < whisper_full_n_segments(context.get()); i++)
      text += whisper_full_get_segment_text(context.get(), i);
    on_text_(text);
    std::fprintf(stderr, "timing phrase_ms=%d decode_ms=%lld text_after_speech_ms=%lld\n", count / (kSampleRate / 1000),
                 Milliseconds(Clock::now() - started), Milliseconds(Clock::now() - phrase.spoken));
  }
}
