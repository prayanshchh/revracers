#include <algorithm>
#include <cmath>
#include <vector>
#include <emscripten/emscripten.h>

#include <track.h>
#include <robottools.h>

#include "game.h"

namespace
{
const size_t blockSize = 64;
const double roundingSlack = 1 + 1e-9;

struct Middle
{
    tTrackSeg *seg;
    double x, y;
};

struct Block
{
    double left, right, bottom, top;
};

std::vector<Middle> middles;
std::vector<Block> blocks;

double segmentExtent(const tTrackSeg *seg)
{
    return seg->type == TR_STR ? seg->length : seg->arc;
}

Middle middleOf(tTrackSeg *seg)
{
    tTrkLocPos middle = {};
    middle.seg = seg;
    middle.type = TR_LPOS_MAIN;
    middle.toStart = (tdble)(segmentExtent(seg) / 2);
    middle.toRight = middle.toLeft = seg->width / 2;
    tdble x = 0, y = 0;
    RtTrackLocal2Global(&middle, &x, &y, TR_TOMIDDLE);
    return {seg, x, y};
}

double squaredGap(const Block &block, double x, double y)
{
    const double dx = std::max({block.left - x, x - block.right, 0.0});
    const double dy = std::max({block.bottom - y, y - block.top, 0.0});
    return dx * dx + dy * dy;
}
}

void sdNearestSegmentInit(tTrack *track)
{
    middles.clear();
    blocks.clear();
    tTrackSeg *seg = track->seg;
    for (int i = 0; i < track->nseg; i++, seg = seg->next)
    {
        const Middle middle = middleOf(seg);
        if (i % blockSize == 0)
            blocks.push_back({middle.x, middle.x, middle.y, middle.y});
        Block &block = blocks.back();
        block.left = std::min(block.left, middle.x);
        block.right = std::max(block.right, middle.x);
        block.bottom = std::min(block.bottom, middle.y);
        block.top = std::max(block.top, middle.y);
        middles.push_back(middle);
    }
}

extern "C"
{
EMSCRIPTEN_KEEPALIVE int sdSegmentMiddles(double *out)
{
    for (size_t i = 0; i < middles.size(); i++)
    {
        out[i * 2] = middles[i].x;
        out[i * 2 + 1] = middles[i].y;
    }
    return (int)middles.size();
}

EMSCRIPTEN_KEEPALIVE int sdSegmentAt(double x, double y)
{
    size_t first = 0;
    double firstGap = INFINITY;
    for (size_t b = 0; b < blocks.size(); b++)
    {
        const double gap = squaredGap(blocks[b], x, y);
        if (gap < firstGap)
        {
            firstGap = gap;
            first = b;
        }
    }

    size_t best = 0;
    double bestGap = INFINITY;
    double squaredReach = INFINITY;
    const auto search = [&](size_t b)
    {
        const size_t end = std::min(middles.size(), (b + 1) * blockSize);
        for (size_t i = b * blockSize; i < end; i++)
        {
            const double dx = middles[i].x - x, dy = middles[i].y - y;
            if (dx * dx + dy * dy > squaredReach)
                continue;
            const double gap = hypot(dx, dy);
            if (gap < bestGap || (gap == bestGap && i < best))
            {
                bestGap = gap;
                best = i;
                squaredReach = gap * gap * roundingSlack;
            }
        }
    };
    search(first);
    for (size_t b = 0; b < blocks.size(); b++)
        if (b != first && squaredGap(blocks[b], x, y) <= squaredReach)
            search(b);
    return (int)best;
}
}

tTrackSeg *sdNearestSegment(double x, double y)
{
    return middles[sdSegmentAt(x, y)].seg;
}
