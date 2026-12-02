// Throwaway trainer. Build with g++ -std=c++20 -O3 -Wall -Wextra.
#include <algorithm>
#include <array>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

using u32 = uint32_t;
using u64 = uint64_t;
constexpr std::string_view alphabet = " abcdefghijklmnopqrstuvwxyz.,'-:;/!?()\"%+&=_[]$#@*\\<>|~`^{}";
constexpr int start = 60, end = 61, escape = 62, digit = 63, orders = 13;
constexpr u64 mask48 = (u64{1} << 48) - 1;
constexpr u32 mask24 = (u32{1} << 24) - 1;
constexpr u32 wordSeed = 0x9e3779b9;
constexpr std::array<int, orders> rankWeight{32, 24, 20, 16, 13, 11, 9, 8, 7, 10, 5, 4, 3};

u64 mix(u64 h) {
    h = (h ^ (h >> 30)) * 0xbf58476d1ce4e5b9ULL;
    h = (h ^ (h >> 27)) * 0x94d049bb133111ebULL;
    return h ^ (h >> 31);
}

constexpr std::array<int, 3> longOrders{10, 12, 16};
constexpr u32 baseLo = 16777619, baseHi = 65599;
u32 power(u32 base, int length) {
    u32 value = 1;
    for (int i = 0; i < length; ++i) value *= base;
    return value;
}

struct LongHistory {
    const int order;
    const u32 powLo = power(baseLo, order), powHi = power(baseHi, order);
    u32 lo = 0, hi = 0;
    std::array<int, 16> ring{};
    void update(int token, size_t index) {
        const int expired = ring[index % order];
        ring[index % order] = token;
        lo = lo * baseLo + u32(token) - u32(expired) * powLo;
        hi = hi * baseHi + u32(token) - u32(expired) * powHi;
    }
    u64 key() const { return (u64(hi & 0xffff) << 32) | lo; }
};

bool letter(int token) { return token >= 1 && token <= 26; }

struct History {
    u64 suffix = 0;
    u32 word = wordSeed, previousWord = 0;
    int last = start, prior = start, casing = 0;
    int caseRow() const {
        if (letter(last)) return casing;
        if (last == start || last == 34 || last == 35 || last == 27) return 4;
        if (last == 0 && (prior == 27 || prior == 34 || prior == 35)) return 4;
        if (last == 30 || last == 29) return 5;
        return last == 0 ? 6 : 7;
    }
    void update(int token, bool upper) {
        if (letter(token)) {
            casing = upper ? (letter(last) ? 2 : 1) : (letter(last) && casing ? 3 : 0);
            word = (word ^ u32(token)) * 16777619;
        } else {
            if (token == 0 && letter(last)) previousWord = word;
            else previousWord = 0;
            word = wordSeed;
        }
        prior = last;
        last = token;
        suffix = ((suffix << 6) | token) & mask48;
    }
    u64 wordKey() const {
        return u64(previousWord) * 65536 + (((word >> 16) ^ word) & 65535);
    }
};

class Counts {
    std::vector<u64> keys{std::vector<u64>(1 << 16)};
    std::vector<u32> values{std::vector<u32>(keys.size())};
    size_t used = 0;
    size_t find(u64 key) const {
        size_t slot = mix(key) & (keys.size() - 1);
        while (keys[slot] && keys[slot] != key) slot = (slot + 1) & (keys.size() - 1);
        return slot;
    }
    void grow() {
        auto oldKeys = std::move(keys);
        auto oldValues = std::move(values);
        keys.resize(oldKeys.size() * 2);
        values.resize(keys.size());
        for (size_t i = 0; i < oldKeys.size(); ++i) if (oldKeys[i]) {
            const auto slot = find(oldKeys[i]);
            keys[slot] = oldKeys[i];
            values[slot] = oldValues[i];
        }
    }
public:
    void add(u64 key) {
        ++key; // zero is an unused slot
        const auto slot = find(key);
        if (!keys[slot]) {
            keys[slot] = key;
            ++used;
        }
        ++values[slot];
        if (used * 10 > keys.size() * 7) grow();
    }
    std::vector<u64> sorted() {
        std::vector<u64> entries;
        for (size_t i = 0; i < keys.size(); ++i) if (keys[i]) {
            if (values[i] >= 2) entries.push_back(keys[i] - 1);
        }
        std::sort(entries.begin(), entries.end());
        return entries;
    }
    u32 get(u64 key) const { return values[find(key + 1)]; }
};

void integer(std::ostream& out, u64 value, int width) {
    for (int i = 0; i < width; ++i) out.put(char(value >> (8 * i)));
}

void writeRows(Counts& counts, int order) {
    auto entries = counts.sorted();
    std::ofstream out(".models/order-" + std::to_string(order) + ".rows", std::ios::binary);
    u64 written = 0;
    for (size_t begin = 0, stop = 0; begin < entries.size(); begin = stop) {
        const u64 context = entries[begin] >> 6;
        u64 total = 0;
        while (stop < entries.size() && (entries[stop] >> 6) == context) total += counts.get(entries[stop++]);
        const auto distinct = stop - begin;
        const auto score = std::min<u64>(100000, total * rankWeight[order] / (3 + distinct));
        integer(out, context, 6);
        integer(out, distinct, 1);
        integer(out, score, 3);
        for (size_t i = begin; i < stop; ++i) {
            const u32 count = counts.get(entries[i]);
            const u32 frequency = total > 8192 ? std::max<u64>(1, count * u64{8192} / total) : count;
            integer(out, entries[i] & 63, 1);
            integer(out, frequency, 2);
        }
        ++written;
    }
    if (!out) throw std::runtime_error("could not write rows");
    std::cerr << "order " << order << ": " << written << " rows, " << entries.size() << " transitions\n";
}

int main(int argc, char** argv) {
    if (argc < 4) throw std::runtime_error("usage: train-textbig ORDER SAMPLE_PERCENT TRAIN_FILE...");
    const int order = std::stoi(argv[1]), percent = std::stoi(argv[2]);
    if (order < 0 || order >= orders || percent < 1 || percent > 100) throw std::runtime_error("invalid training arguments");
    const int width = order >= 10 ? longOrders[order - 10] : order;
    const u64 suffixMask = (u64{1} << (6 * std::min(order, 8))) - 1;
    std::array<int, 256> tokens;
    tokens.fill(escape);
    for (size_t i = 0; i < alphabet.size(); ++i) tokens[uint8_t(alphabet[i])] = i;
    for (int i = 'A'; i <= 'Z'; ++i) tokens[i] = 1 + i - 'A';
    for (int i = '0'; i <= '9'; ++i) tokens[i] = digit;
    Counts counts;
    std::array<std::array<u32, 2>, 8> cases{};
    u64 lineIndex = 0, bytes = 0;
    for (int fileIndex = 3; fileIndex < argc; ++fileIndex) {
        std::ifstream file(argv[fileIndex], std::ios::binary);
        if (!file) throw std::runtime_error(std::string("cannot read ") + argv[fileIndex]);
        for (std::string line; std::getline(file, line);) {
            if (mix(++lineIndex) % 100 >= unsigned(percent)) continue;
            bytes += line.size();
            History history;
            LongHistory longer{width};
            for (size_t i = 0; i <= line.size(); ++i) {
                const auto byte = i == line.size() ? uint8_t{0} : uint8_t(line[i]);
                const int token = i == line.size() ? end : tokens[byte];
                const bool upper = byte >= 'A' && byte <= 'Z';
                if (order == 9 ? history.previousWord != 0 : i >= unsigned(width)) {
                    const u64 key = order == 9 ? history.wordKey()
                        : order >= 10 ? longer.key() : history.suffix & suffixMask;
                    counts.add((key << 6) | token);
                }
                if (order == 0 && letter(token)) ++cases[history.caseRow()][upper];
                if (order >= 10) longer.update(token, i);
                else history.update(token, upper);
            }
        }
    }
    writeRows(counts, order);
    if (order == 0) {
        std::ofstream out(".models/case.bin", std::ios::binary);
        for (const auto& count : cases) {
            const auto total = u64(count[0]) + count[1] + 2;
            integer(out, std::clamp<u64>((u64(count[0]) + 1) * 4096 / total, 1, 4095), 2);
        }
    }
    std::cerr << "order " << order << ": " << bytes << " sampled training bytes\n";
}
