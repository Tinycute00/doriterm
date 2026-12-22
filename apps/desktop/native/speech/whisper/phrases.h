// Cuts the audio into phrases from the voice detector's probabilities, one 32 ms window at a time (#749).
#pragma once
#include "audio-input.h"
#include <algorithm>
#include <optional>
#include <vector>

class Phrases {
 public:
  /** Takes one window; returns a phrase when this window ended one. */
  std::optional<std::vector<float>> Add(const float* window, float probability) {
    samples_.insert(samples_.end(), window, window + kWindow);
    probabilities_.push_back(probability);
    // The lower bar inside a phrase keeps a soft syllable from ending it.
    const bool voice = probability >= (voiced_ >= kMinVoiced ? 0.35f : 0.5f);
    if (voice) {
      voiced_++;
      quiet_ = 0;
    } else {
      quiet_++;
    }
    if (voiced_ < kMinVoiced) {
      if (quiet_ > kPad) {
        voiced_ = 0; // a click, not a voice
        Drop(probabilities_.size() - kPad);
      }
      return std::nullopt;
    }
    // A long phrase ends at a shorter pause: most of it is then recognized while the person still speaks.
    if (quiet_ >= (probabilities_.size() >= kLong ? kShortPause : kPause))
      return Take(probabilities_.size() - quiet_ + kPad, true);
    if (probabilities_.size() < kLongest) return std::nullopt;
    // Whisper hears 30 s at once: cut a longer phrase at its quietest moment of the last 5 s.
    const auto quietest = std::min_element(probabilities_.end() - kCutRange, probabilities_.end() - 1);
    return Take(static_cast<size_t>(quietest - probabilities_.begin()) + 1, false);
  }

  /** What was being said when the audio ended. */
  std::optional<std::vector<float>> Finish() {
    if (!Speaking()) return std::nullopt;
    return Take(probabilities_.size(), true);
  }

  /** Whether the last window belongs to a phrase that has not ended. */
  bool Speaking() const { return voiced_ >= kMinVoiced; }
  /** Whether the last window was voice rather than the pause after it. */
  bool Voice() const { return Speaking() && quiet_ == 0; }

 private:
  static constexpr size_t kMinVoiced = 6;   // 192 ms
  static constexpr size_t kPad = 9;         // 288 ms kept on both sides
  static constexpr size_t kPause = 19;      // 608 ms
  static constexpr size_t kShortPause = 10; // 320 ms
  static constexpr size_t kLong = 94;       // 3 s
  static constexpr size_t kLongest = 780;   // 25 s
  static constexpr size_t kCutRange = 156;  // 5 s

  void Drop(size_t windows) {
    samples_.erase(samples_.begin(), samples_.begin() + static_cast<std::ptrdiff_t>(windows * kWindow));
    probabilities_.erase(probabilities_.begin(), probabilities_.begin() + static_cast<std::ptrdiff_t>(windows));
  }

  std::vector<float> Take(size_t windows, bool ended) {
    std::vector<float> phrase(samples_.begin(), samples_.begin() + static_cast<std::ptrdiff_t>(windows * kWindow));
    Drop(windows);
    if (ended) voiced_ = quiet_ = 0;
    return phrase;
  }

  std::vector<float> samples_;
  std::vector<float> probabilities_;
  size_t voiced_ = 0;
  size_t quiet_ = 0;
};
