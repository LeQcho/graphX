#pragma once
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <mutex>

namespace graphx {
// One producer (pipe reader), one SDK consumer. Never allocate in the callback.
class StereoBuffer {
    static constexpr size_t capacity = 48000 / 4;
    std::array<int16_t,capacity*2> samples{};
    size_t readPos = 0, count = 0;
    std::mutex lock;
public:
    size_t write(const int16_t* input, size_t frames) {
        std::lock_guard<std::mutex> guard(lock);
        const size_t accepted = std::min(frames,capacity-count);
        for (size_t i=0;i<accepted;++i) {
            const size_t dst=((readPos+count+i)%capacity)*2;
            samples[dst]=input[i*2]; samples[dst+1]=input[i*2+1];
        }
        count+=accepted;
        return accepted;
    }
    size_t read(int16_t* output, size_t frames) {
        std::lock_guard<std::mutex> guard(lock);
        const size_t used=std::min(frames,count);
        for (size_t i=0;i<used;++i) {
            const size_t src=((readPos+i)%capacity)*2;
            output[2*i]=samples[src]; output[2*i+1]=samples[src+1];
        }
        readPos=(readPos+used)%capacity; count-=used;
        std::fill(output+2*used,output+2*frames,0);
        return used;
    }
    void clear() { std::lock_guard<std::mutex> guard(lock); count=0;readPos=0; }
};
// Difference of sample boundaries avoids accumulating fractional-frame error.
inline int64_t audioBoundary(int64_t at,int64_t scale) { return at*48000/scale; }
}
