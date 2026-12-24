#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>

#include <tgf.h>
#include <track.h>
#include <robottools.h>

#include "game.h"

extern "C" void __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(tTrackSeg *seg, tdble x, tdble y, tTrkLocPos *p, int type);

namespace
{
const char *const cornersSection = "Open Corners";

struct Row
{
    double distance;
    double near;
    double seam;
    double partner;
    double rise;
};

struct Corner
{
    int sign;
    std::vector<Row> rows;
};

std::vector<Corner> corners;
std::vector<int> cornerOf;
std::vector<tTrackSeg *> mains;

std::vector<Row> readRows(tTrack *track, const char *section)
{
    std::vector<Row> rows;
    char name[32];
    for (int entry = 0;; entry++)
    {
        snprintf(name, sizeof(name), "rows %03d", entry);
        const char *cursor = GfParmGetStr(track->params, section, name, nullptr);
        if (!cursor)
            return rows;
        while (*cursor)
        {
            double value[5];
            char *end = nullptr;
            for (double &v : value)
            {
                v = strtod(cursor, &end);
                if (end == cursor)
                    return rows;
                cursor = *end ? end + 1 : end;
            }
            rows.push_back({value[0], value[1], value[2], value[3], value[4]});
        }
    }
}

void readCorners(tTrack *track)
{
    char section[64];
    for (int index = 1;; index++)
    {
        snprintf(section, sizeof(section), "%s/%d", cornersSection, index);
        if (!GfParmExistsSection(track->params, section))
            return;
        Corner corner = {(int)GfParmGetNum(track->params, section, "sign", nullptr, 0.0f), readRows(track, section)};
        if (corner.rows.size() > 1)
            corners.push_back(corner);
    }
}

void indexMains(tTrack *track)
{
    mains.assign(track->nseg, nullptr);
    cornerOf.assign(track->nseg, -1);
    tTrackSeg *seg = track->seg;
    for (int i = 0; i < track->nseg; i++, seg = seg->next)
    {
        if (seg->id < 0 || seg->id >= track->nseg)
            continue;
        mains[seg->id] = seg;
        for (size_t c = 0; c < corners.size(); c++)
            if (seg->lgfromstart + seg->length > corners[c].rows.front().distance && seg->lgfromstart < corners[c].rows.back().distance)
                cornerOf[seg->id] = (int)c;
    }
}

const Corner *cornerAt(const tTrackSeg *seg)
{
    if (corners.empty() || !seg || seg->id < 0 || seg->id >= (int)cornerOf.size() || cornerOf[seg->id] < 0)
        return nullptr;
    return &corners[cornerOf[seg->id]];
}

bool rowAt(const Corner &corner, double distance, Row &out)
{
    const std::vector<Row> &rows = corner.rows;
    if (distance < rows.front().distance || distance > rows.back().distance)
        return false;
    size_t k = std::upper_bound(rows.begin(), rows.end(), distance, [](double d, const Row &row) { return d < row.distance; }) - rows.begin();
    k = std::min(std::max(k, (size_t)1), rows.size() - 1);
    const Row &a = rows[k - 1];
    const Row &b = rows[k];
    double t = (distance - a.distance) / (b.distance - a.distance);
    auto mix = [t](double from, double to) { return from + (to - from) * t; };
    out = {distance, mix(a.near, b.near), mix(a.seam, b.seam), mix(a.partner, b.partner), mix(a.rise, b.rise)};
    return true;
}

tTrackSeg *mainAt(double distance)
{
    for (tTrackSeg *seg : mains)
        if (seg && distance >= seg->lgfromstart && distance < seg->lgfromstart + seg->length)
            return seg;
    return nullptr;
}

double along(const tTrackSeg *main, tdble toStart)
{
    return main->lgfromstart + (main->type == TR_STR ? toStart : toStart * main->radius);
}

double beyondEdge(const Corner &corner, const tTrkLocPos *p, const tTrackSeg *main)
{
    const int side = corner.sign > 0 ? TR_SIDE_LFT : TR_SIDE_RGT;
    const double inner = corner.sign > 0 ? p->toRight : p->seg->width - p->toRight;
    if (p->seg->type2 == TR_MAIN)
        return inner - main->width;
    if (p->seg->type2 == (corner.sign > 0 ? TR_LBORDER : TR_RBORDER))
        return inner;
    if (p->seg->type2 != (corner.sign > 0 ? TR_LSIDE : TR_RSIDE) || !main->side[side])
        return -1.0;
    const double width = RtTrackGetWidth(p->seg, p->toStart);
    return main->side[side]->width + (corner.sign > 0 ? p->toRight : width - p->toRight);
}
}

void sdOpenCornerInit(tTrack *track)
{
    corners.clear();
    readCorners(track);
    indexMains(track);
}

tTrackSeg *sdOpenCornerFrom(tTrackSeg *seg, tdble x, tdble y, tTrkLocPos *p, int type)
{
    const Corner *corner = cornerAt(p->seg);
    if (!corner)
        return seg;
    tTrkLocPos here = *p;
    if (type != TR_LPOS_MAIN)
        __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(seg, x, y, &here, TR_LPOS_MAIN);
    Row row;
    if (!rowAt(*corner, along(here.seg, here.toStart), row) || corner->sign * here.toMiddle <= row.seam)
        return seg;
    tTrackSeg *across = mainAt(row.partner);
    if (!across)
        return seg;
    tTrkLocPos there;
    __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(across, x, y, &there, TR_LPOS_MAIN);
    if (std::fabs(there.toMiddle) >= std::fabs(here.toMiddle))
        return seg;
    __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(across, x, y, p, type);
    return across;
}

double sdOpenCornerRise(tTrkLocPos *p)
{
    const Corner *corner = cornerAt(p->seg);
    if (!corner)
        return 0.0;
    const tTrackSeg *main = mains[p->seg->id];
    const double beyond = beyondEdge(*corner, p, main);
    Row row;
    if (beyond <= 0.0 || !rowAt(*corner, along(main, p->toStart), row))
        return 0.0;
    return row.rise * std::max(main->width / 2 + beyond - row.near, 0.0) / (row.seam - row.near);
}
