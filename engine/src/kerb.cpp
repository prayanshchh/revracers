#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <unordered_map>
#include <vector>
#include <emscripten/emscripten.h>

#include <tgf.h>
#include <track.h>
#include <raceman.h>
#include <robottools.h>

#include "game.h"
#include "sim.h"

extern "C" tdble __real__Z14RtTrackHeightLP9TrkLocPos(tTrkLocPos *p);

namespace
{
const char *const startName = "kerb start";
const char *const widthName = "kerb width";

struct Band
{
    tdble start;
    tdble width;
    tTrackSeg *plain;
};

std::unordered_map<const tTrackSeg *, Band> bands;
std::vector<tTrackSeg *> owned;

void clearBands()
{
    for (tTrackSeg *seg : owned)
        free(seg);
    owned.clear();
    bands.clear();
}

void addBand(tTrack *track, tTrackSeg *main, tTrackSeg *border, const char *side)
{
    if (!border || border->style != TR_CURB || !main->name)
        return;
    char path[256];
    snprintf(path, sizeof(path), "%s/%s/%s/%s", TRK_SECT_MAIN, TRK_LST_SEGMENTS, main->name, side);
    tdble start = GfParmGetNum(track->params, path, startName, nullptr, 0.0f);
    if (start <= 0.0f || start >= border->width)
        return;
    tdble width = GfParmGetNum(track->params, path, widthName, nullptr, border->width - start);
    width = std::min(width, border->width - start);
    if (width <= 0.0f)
        return;
    tTrackSeg *plain = (tTrackSeg *)malloc(sizeof(tTrackSeg));
    memcpy(plain, border, sizeof(tTrackSeg));
    plain->surface = main->surface;
    plain->style = TR_PLAN;
    plain->height = 0.0f;
    owned.push_back(plain);
    bands[border] = {start, width, plain};
}

tdble inward(const tTrackSeg *border, tdble toRight)
{
    return border->type2 == TR_RBORDER ? border->width - toRight : toRight;
}

tTrackSeg *sideOf(tTrkLocPos *p, tdble &tr)
{
    tTrackSeg *seg = p->seg;
    tr = p->toRight;
    if (tr < 0 && seg->rside)
    {
        seg = seg->rside;
        tr += seg->width;
        if (tr < 0 && seg->rside)
        {
            seg = seg->rside;
            tr += RtTrackGetWidth(seg, p->toStart);
        }
    }
    else if (tr > seg->width && seg->lside)
    {
        tr -= seg->width;
        seg = seg->lside;
        if (tr > seg->width && seg->lside)
        {
            tr -= RtTrackGetWidth(seg, p->toStart);
            seg = seg->lside;
        }
    }
    return seg;
}
}

void sdKerbInit(tTrack *track)
{
    clearBands();
    tTrackSeg *start = track->seg;
    tTrackSeg *seg = start;
    do
    {
        addBand(track, seg, seg->lside, "Left Border");
        addBand(track, seg, seg->rside, "Right Border");
        seg = seg->next;
    } while (seg && seg != start);
}

tTrackSeg *sdKerbSeg(tTrackSeg *seg, tdble toRight)
{
    if (bands.empty() || !seg)
        return seg;
    auto band = bands.find(seg);
    if (band == bands.end())
        return seg;
    tdble across = inward(seg, toRight) - band->second.start;
    return across < 0.0f || across > band->second.width ? band->second.plain : seg;
}

static tdble kerbRise(tTrkLocPos *p)
{
    if (!p->seg)
        return 0.0f;
    tdble tr = 0.0f;
    tTrackSeg *seg = sideOf(p, tr);
    if (seg->style != TR_CURB)
        return 0.0f;
    tdble across = inward(seg, tr);
    tdble width = seg->width;
    auto band = bands.find(seg);
    if (band != bands.end())
    {
        across -= band->second.start;
        width = band->second.width;
    }
    if (across <= 0.0f || across > width)
        return 0.0f;
    tdble lg = seg->type == TR_STR ? p->toStart : p->toStart * seg->radius;
    tdble noise = seg->surface->kRoughness * sin(seg->surface->kRoughWaveLen * lg);
    return across * atan2(seg->height, width) + noise * across / width;
}

extern "C" EMSCRIPTEN_KEEPALIVE int sdCarsKerb(double *out, int limit)
{
    int count = std::min(limit, ReInfo->s->_ncars);
    for (int index = 0; index < count; index++)
        for (int i = 0; i < 4; i++)
            out[index * 4 + i] = kerbRise(&SimCarTable[index].wheel[i].trkPos);
    return count;
}

static tdble surfaceHeight(tTrkLocPos *p)
{
    if (bands.empty() || !p->seg)
        return __real__Z14RtTrackHeightLP9TrkLocPos(p);
    tdble tr = 0.0f;
    tTrackSeg *seg = sideOf(p, tr);
    auto band = bands.find(seg);
    if (band == bands.end())
        return __real__Z14RtTrackHeightLP9TrkLocPos(p);
    tTrkLocPos flat = *p;
    flat.seg = band->second.plain;
    flat.toRight = tr;
    tdble across = inward(seg, tr) - band->second.start;
    tdble width = band->second.width;
    if (across <= 0.0f || across > width)
        return __real__Z14RtTrackHeightLP9TrkLocPos(&flat);
    tdble lg = seg->type == TR_STR ? p->toStart : p->toStart * seg->radius;
    tdble base = seg->vertex[TR_SR].z + p->toStart * seg->Kzl + tr * tan(seg->angle[TR_XS] + p->toStart * seg->Kzw);
    tdble noise = seg->surface->kRoughness * sin(seg->surface->kRoughWaveLen * lg);
    return base + across * atan2(seg->height, width) + noise * across / width;
}

extern "C" tdble __wrap__Z14RtTrackHeightLP9TrkLocPos(tTrkLocPos *p)
{
    return surfaceHeight(p) + (tdble)sdOpenCornerRise(p);
}
