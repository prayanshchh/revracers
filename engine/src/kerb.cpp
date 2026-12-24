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
const char *const insideName = "kerb inside";

struct Band
{
    tdble start;
    tdble width;
    tdble inside;
    tTrackSeg *plain;
};

struct Lip
{
    tdble inside;
    tdble width;
    tdble height;
    tTrackSeg *road;
    tTrackSeg *kerb;
};

std::unordered_map<const tTrackSeg *, Band> bands;
std::unordered_map<const tTrackSeg *, Lip> leftLips;
std::unordered_map<const tTrackSeg *, Lip> rightLips;
std::vector<tTrackSeg *> owned;

void clearBands()
{
    for (tTrackSeg *seg : owned)
        free(seg);
    owned.clear();
    bands.clear();
    leftLips.clear();
    rightLips.clear();
}

tTrackSeg *copyOf(const tTrackSeg *seg, tTrackSurface *surface)
{
    tTrackSeg *copy = (tTrackSeg *)malloc(sizeof(tTrackSeg));
    memcpy(copy, seg, sizeof(tTrackSeg));
    copy->surface = surface;
    owned.push_back(copy);
    return copy;
}

void addBand(tTrack *track, tTrackSeg *main, tTrackSeg *border, const char *side)
{
    if (!border || border->style != TR_CURB || !main->name)
        return;
    char path[256];
    snprintf(path, sizeof(path), "%s/%s/%s/%s", TRK_SECT_MAIN, TRK_LST_SEGMENTS, main->name, side);
    tdble inside = GfParmGetNum(track->params, path, insideName, nullptr, 0.0f);
    tdble start = inside > 0.0f ? 0.0f : GfParmGetNum(track->params, path, startName, nullptr, 0.0f);
    if ((start <= 0.0f && inside <= 0.0f) || start >= border->width)
        return;
    tdble width = GfParmGetNum(track->params, path, widthName, nullptr, border->width - start);
    width = std::min(width, border->width - start);
    if (width <= 0.0f)
        return;
    tTrackSeg *plain = copyOf(border, main->surface);
    plain->style = TR_PLAN;
    plain->height = 0.0f;
    bands[border] = {start, width, inside, plain};
    if (inside <= 0.0f)
        return;
    auto &lips = border == main->lside ? leftLips : rightLips;
    Lip lip = {inside, inside + width, border->height, main, copyOf(main, border->surface)};
    lips[main] = lip;
    lips[lip.kerb] = lip;
}

const Lip *lipAt(const tTrackSeg *seg, tdble toRight, tdble &across)
{
    auto left = leftLips.find(seg);
    if (left != leftLips.end() && toRight > seg->width - left->second.inside)
    {
        across = toRight - seg->width + left->second.inside;
        return &left->second;
    }
    auto right = rightLips.find(seg);
    if (right != rightLips.end() && toRight < right->second.inside)
    {
        across = right->second.inside - toRight;
        return &right->second;
    }
    return nullptr;
}

tdble kerbShape(const tTrackSeg *seg, const tTrackSurface *surface, tdble toStart, tdble across, tdble width, tdble height)
{
    return sdKerbRise(surface, seg->type == TR_STR ? toStart : toStart * seg->radius, across, width, height);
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

tdble sdKerbRise(const tTrackSurface *surface, tdble along, tdble across, tdble width, tdble height)
{
    tdble noise = surface->kRoughness * sin(surface->kRoughWaveLen * along);
    return across * atan2(height, width) + noise * across / width;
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
    tdble onRoad = 0.0f;
    if (const Lip *lip = lipAt(seg, toRight, onRoad))
        return lip->kerb;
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
    double distance = 0.0, lateral = 0.0, room = 0.0;
    if (sdRoadEdgeAt(*p, &distance, &lateral, &room))
        return (tdble)sdRoadEdgeRise(p);
    tdble tr = 0.0f;
    tTrackSeg *seg = sideOf(p, tr);
    tdble across = 0.0f;
    if (const Lip *lip = lipAt(seg, tr, across))
        return kerbShape(seg, lip->kerb->surface, p->toStart, across, lip->width, lip->height);
    if (seg->style != TR_CURB)
        return 0.0f;
    across = inward(seg, tr);
    tdble width = seg->width;
    auto band = bands.find(seg);
    if (band != bands.end())
    {
        across += band->second.inside - band->second.start;
        width = band->second.inside + band->second.width;
    }
    if (across <= 0.0f || across > width)
        return 0.0f;
    return kerbShape(seg, seg->surface, p->toStart, across, width, seg->height);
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
    tdble onRoad = 0.0f;
    if (const Lip *lip = lipAt(seg, tr, onRoad))
    {
        tTrkLocPos road = *p;
        road.seg = lip->road;
        return __real__Z14RtTrackHeightLP9TrkLocPos(&road) + kerbShape(seg, lip->kerb->surface, p->toStart, onRoad, lip->width, lip->height);
    }
    auto band = bands.find(seg);
    if (band == bands.end())
        return __real__Z14RtTrackHeightLP9TrkLocPos(p);
    tTrkLocPos flat = *p;
    flat.seg = band->second.plain;
    flat.toRight = tr;
    tdble across = inward(seg, tr) - band->second.start + band->second.inside;
    tdble width = band->second.inside + band->second.width;
    if (across <= 0.0f || across > width)
        return __real__Z14RtTrackHeightLP9TrkLocPos(&flat);
    tdble base = seg->vertex[TR_SR].z + p->toStart * seg->Kzl + tr * tan(seg->angle[TR_XS] + p->toStart * seg->Kzw);
    return base + kerbShape(seg, seg->surface, p->toStart, across, width, seg->height);
}

extern "C" tdble __wrap__Z14RtTrackHeightLP9TrkLocPos(tTrkLocPos *p)
{
    return surfaceHeight(p) + (tdble)sdOpenCornerRise(p) + (tdble)sdRoadEdgeRise(p);
}
