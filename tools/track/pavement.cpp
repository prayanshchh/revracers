// Predict the aggregate (red) layer of pavement.py. The build stores the
// difference from the artist's source, including any rounding differences.
// The same WebAssembly module runs here and in the browser's image worker.
#include <cmath>
#include <cstdint>

namespace {
using Wide = __uint128_t;
using Word = uint64_t;

// PCG64 state and stream from numpy.random.default_rng(5123).
constexpr Wide seed = (Wide(0x95175e774aab034aULL) << 64) | 0xeea8331e5a43cb7dULL;
constexpr Wide increment = (Wide(0x0dfb159f711621e9ULL) << 64) | 0x492d7fd041907915ULL;
constexpr Wide multiplier = (Wide(0x2360ed051fc65da4ULL) << 64) | 0x4385df649fccf645ULL;
Wide state;

Word next() {
    state = state * multiplier + increment;
    const Word bits = Word(state) ^ Word(state >> 64);
    const int rotation = int(state >> 122);
    return (bits >> rotation) | (bits << ((-rotation) & 63));
}

double uniform() {
    return (next() >> 11) * 0x1p-53;
}

// Stratify the normal distribution into 256 equal-area rectangles (Ziggurat).
// Most samples use one random word. Matching the rejection and tail draws
// keeps all subsequent samples aligned with the generated texture.
constexpr double edge = 3.6541528853610088;
constexpr double area = 0.004928673233974655;
double width[256], density[256];

void rectangles() {
    width[255] = edge;
    density[255] = std::exp(-0.5 * edge * edge);
    width[0] = area / density[255];
    density[0] = 1;
    for (int i = 254; i > 0; --i) {
        density[i] = density[i + 1] + area / width[i + 1];
        width[i] = std::sqrt(-2 * std::log(density[i]));
    }
}

double normal() {
    for (;;) {
        const Word word = next();
        const int i = word & 255;
        const Word bits = (word >> 9) & 0xfffffffffffffULL;
        const double x = bits * 0x1p-52 * width[i];
        if (i == 0) {
            if (x < edge) return word & 256 ? -x : x;
            double dx, dy;
            do {
                dx = -std::log1p(-uniform()) / edge;
                dy = -std::log1p(-uniform());
            } while (2 * dy <= dx * dx);
            return bits & 256 ? -edge - dx : edge + dx;
        }
        if ((i > 1 && x < width[i - 1]) ||
            density[i] + uniform() * (density[i - 1] - density[i]) < std::exp(-0.5 * x * x))
            return word & 256 ? -x : x;
    }
}

constexpr int side = 1024, pixels = side * side;
float noise[pixels], vertical[pixels], aggregate[pixels];
uint8_t red[pixels];

// The tile repeats at both edges. Process whole rows in each pass so the
// compiler can vectorize the inner loop, even for the widest Gaussian.
template<int radius>
void blur(double sigma) {
    float weight[radius + 1];
    const auto gaussian = [sigma](int d) { return std::exp(-0.5 * d * d / (sigma * sigma)); };
    double sum = 1;
    for (int d = 1; d <= radius; ++d) sum += 2 * gaussian(d);
    for (int d = 0; d <= radius; ++d) weight[d] = float(gaussian(d) / sum);

    for (int y = 0; y < side; ++y) {
        float* row = vertical + y * side;
        for (int x = 0; x < side; ++x) row[x] = noise[y * side + x] * weight[0];
        for (int d = 1; d <= radius; ++d) {
            const float* above = noise + ((y - d) & (side - 1)) * side;
            const float* below = noise + ((y + d) & (side - 1)) * side;
            for (int x = 0; x < side; ++x) row[x] += (above[x] + below[x]) * weight[d];
        }
    }
    for (int y = 0; y < side; ++y) {
        float wrap[side + 2 * radius];
        for (int x = -radius; x < side + radius; ++x)
            wrap[x + radius] = vertical[y * side + (x & (side - 1))];
        float* row = noise + y * side;
        for (int x = 0; x < side; ++x) row[x] = wrap[x + radius] * weight[0];
        for (int d = 1; d <= radius; ++d)
            for (int x = 0; x < side; ++x)
                row[x] += (wrap[x + radius - d] + wrap[x + radius + d]) * weight[d];
    }
}

template<int radius>
void field(double sigma, float weight) {
    for (float& value : noise) value = float(normal());
    if constexpr (radius > 0) blur<radius>(sigma);
    double sum = 0, squares = 0;
    for (float value : noise) {
        sum += value;
        squares += double(value) * value;
    }
    const float mean = float(sum / pixels);
    const float scale = float(1 / std::sqrt(squares / pixels - double(mean) * mean));
    for (int i = 0; i < pixels; ++i) {
        const float value = (noise[i] - mean) * scale;
        if constexpr (radius == 3)
            aggregate[i] = 0.51f - (value < -1.45f) * 0.17f + (value > 1.62f) * 0.12f;
        aggregate[i] += weight * value;
    }
}
}  // namespace

extern "C" uint8_t* stone() {
    state = seed;
    rectangles();
    field<3>(0.85, 0.12f);
    field<0>(0, 0.075f);
    field<12>(3, 0.062f);
    field<52>(13, 0.034f);
    for (int i = 0; i < pixels; ++i)
        red[i] = uint8_t(std::fmax(0.f, std::fmin(255.f, aggregate[i] * 255.f)));
    return red;
}
