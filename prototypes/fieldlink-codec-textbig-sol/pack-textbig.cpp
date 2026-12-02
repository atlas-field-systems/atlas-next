// Read counts from the trainer and pack a family of size-bounded model tables.
#include <array>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

using Bytes = std::vector<uint8_t>;
using u32 = uint32_t;
using u64 = uint64_t;
constexpr int orders = 13, maxScore = 100000, fixedBytes = 20 + 8 * orders;

Bytes read(const std::string& name) {
    auto path = ".models/" + name;
    Bytes bytes(std::filesystem::file_size(path));
    std::ifstream file(path, std::ios::binary);
    if (!file.read(reinterpret_cast<char*>(bytes.data()), bytes.size())) throw std::runtime_error("cannot read " + path);
    return bytes;
}

u32 uint24(const uint8_t* ptr) { return u32(ptr[0]) | (u32(ptr[1]) << 8) | (u32(ptr[2]) << 16); }
void push32(Bytes& bytes, u32 value) {
    for (int i = 0; i < 4; ++i) bytes.push_back(uint8_t(value >> (8 * i)));
}
void write(std::ostream& file, const Bytes& bytes) {
    if (!bytes.empty()) file.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
}

template<class Visit>
void visitRows(int order, Visit visit) {
    const auto rows = read("order-" + std::to_string(order) + ".rows");
    for (size_t i = 0; i < rows.size();) {
        const auto* row = rows.data() + i;
        const auto length = row[6];
        visit(row, length, uint24(row + 7));
        i += 10 + 3 * length;
    }
}

int main(int argc, char** argv) {
    if (argc < 2 || argc % 2 == 0) throw std::runtime_error("usage: pack-textbig NAME BYTES [NAME BYTES ...]");
    std::vector<u64> allScores(maxScore + 1), charScores(maxScore + 1);
    for (int order = 0; order < orders; ++order) visitRows(order, [&](const uint8_t*, u32 length, u32 score) {
        allScores[score] += 12 + 3 * length;
        if (order != 9) charScores[score] += 12 + 3 * length;
    });
    const auto cases = read("case.bin");
    if (cases.size() != 16) throw std::runtime_error("invalid case table");
    for (int arg = 1; arg < argc; arg += 2) {
        const std::string name = argv[arg];
        const bool charsOnly = name.ends_with("-char");
        const auto& histogram = charsOnly ? charScores : allScores;
        const u64 budget = std::stoull(argv[arg + 1]);
        if (budget < fixedBytes + 200) throw std::runtime_error("budget too small");
        u64 remaining = budget - fixedBytes;
        int cut = maxScore;
        for (; cut >= 0 && histogram[cut] <= remaining; --cut) remaining -= histogram[cut];

        const std::string path = std::string(".models/") + name + ".bin";
        std::ofstream file(path, std::ios::binary);
        file.write("STB2", 4);
        write(file, cases);
        write(file, Bytes(8 * orders));
        Bytes sections;
        for (int order = 0; order < orders; ++order) {
            Bytes index, symbols;
            if (!charsOnly || order != 9) visitRows(order, [&](const uint8_t* row, u32 length, int score) {
                const u32 bytes = 12 + 3 * length;
                if (score < cut || (score == cut && bytes > remaining)) return;
                if (score == cut) remaining -= bytes;
                push32(index, uint24(row) | (length << 24));
                push32(index, uint24(row + 3));
                push32(index, symbols.size());
                symbols.insert(symbols.end(), row + 10, row + 10 + 3 * length);
            });
            push32(sections, index.size() / 12);
            push32(sections, symbols.size());
            write(file, index);
            write(file, symbols);
        }
        std::cerr << path << ": " << file.tellp() << " bytes, rank cut " << cut << '\n';
        file.seekp(20);
        write(file, sections);
        if (!file) throw std::runtime_error("cannot write " + path);
    }
}
