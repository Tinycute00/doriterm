// Runs Whisper on finished phrases, in order, on its own thread (#749).
#pragma once
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

struct Phrase {
  std::vector<float> samples;
  std::chrono::steady_clock::time_point spoken; // when its last voice was heard
};

struct DecoderOptions {
  std::string model;
  std::string language;
  int threads;
};

class Decoder {
 public:
  /** Loads the model on the decoder's thread, so recording starts at once. `on_text` gets each phrase's words there. */
  Decoder(DecoderOptions options, std::function<void(const std::string&)> on_text);
  ~Decoder();

  void Add(Phrase phrase);
  /** No more phrases follow. */
  void Finish();
  bool Failed() const { return state_.load() == State::kFailed; }
  /** Whether every phrase was decoded after Finish(). */
  bool Done() const { return state_.load() == State::kDone; }

 private:
  enum class State { kWorking, kDone, kFailed };
  State Run();

  const DecoderOptions options_;
  const std::function<void(const std::string&)> on_text_;
  std::mutex mutex_;
  std::condition_variable changed_;
  std::deque<Phrase> phrases_;
  bool finished_ = false;
  std::atomic<bool> cancelled_{false};
  std::atomic<State> state_{State::kWorking};
  std::thread worker_; // last: it uses everything above
};
