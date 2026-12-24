#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <unordered_map>
#include <vector>

#include <tgf.h>
#include <track.h>
#include <robottools.h>

#include "game.h"

namespace
{
const char *const edgesSection = "Road Edges";
const char *const gravelMaterial = "track-gravel";
const int rowFields = 6;

struct Row
{
    double distance;
    double edge;
    double near;
    double far;
    double rise;
    double paved;
};

struct Edge
{
    int sign;
    tTrackSurface *kerb;
    std::vector<Row> rows;
};

struct Place
{
    const Edge *edge;
    Row row;
    double lateral;
    double beyond;
};

struct Grounds
{
    tTrackSeg *road;
    tTrackSeg *kerb;
    tTrackSeg *verge;
    tTrackSeg *gravel;
};

std::vector<Edge> edges;
std::vector<tTrackSeg *> mains;
std::vector<int> besides[2];
std::unordered_map<const tTrackSeg *, Grounds> grounds[2];
std::vector<tTrackSeg *> owned;

int sideIndex(int sign)
{
    return sign > 0 ? 0 : 1;
}

tTrackSurface *surfaceNamed(tTrack *track, const char *material)
{
    for (tTrackSurface *s = track->surfaces; s; s = s->next)
        if (material && strcmp(s->material, material) == 0)
            return s;
    return nullptr;
}

std::vector<Row> readRows(tTrack *track, const char *section)
{
    std::vector<Row> rows;
    for (const auto &v : sdTrackRows(track, section, rowFields))
        rows.push_back({v[0], v[1], v[2], v[3], v[4], v[5]});
    return rows;
}

void readEdges(tTrack *track)
{
    char section[64];
    for (int index = 1;; index++)
    {
        snprintf(section, sizeof(section), "%s/%d", edgesSection, index);
        if (!GfParmExistsSection(track->params, section))
            return;
        Edge edge = {GfParmGetNum(track->params, section, "sign", nullptr, 1.0f) > 0 ? 1 : -1, surfaceNamed(track, GfParmGetStr(track->params, section, "kerb", nullptr)), readRows(track, section)};
        if (edge.rows.size() > 1)
            edges.push_back(edge);
    }
}

tTrackSeg *besideRoad(const tTrackSeg *seg, int sign)
{
    return sign > 0 ? seg->lside : seg->rside;
}

tTrackSeg *copyOf(tTrackSeg *seg, tTrackSurface *surface)
{
    if (!surface || (seg->surface == surface && seg->style == TR_PLAN && seg->height == 0.0f))
        return seg;
    tTrackSeg *copy = (tTrackSeg *)malloc(sizeof(tTrackSeg));
    memcpy(copy, seg, sizeof(tTrackSeg));
    copy->surface = surface;
    copy->style = TR_PLAN;
    copy->height = 0.0f;
    owned.push_back(copy);
    return copy;
}

void addGrounds(tTrack *track, tTrackSeg *main, const Edge &edge)
{
    tTrackSeg *outer = main;
    while (tTrackSeg *next = besideRoad(outer, edge.sign))
        outer = next;
    tTrackSurface *gravel = surfaceNamed(track, gravelMaterial);
    tTrackSurface *kerb = edge.kerb ? edge.kerb : main->surface;
    for (tTrackSeg *seg = main; seg; seg = besideRoad(seg, edge.sign))
        grounds[sideIndex(edge.sign)][seg] = {copyOf(seg, main->surface), copyOf(seg, kerb), copyOf(seg, outer->surface), copyOf(seg, gravel ? gravel : outer->surface)};
}

double along(const tTrackSeg *main, tdble toStart)
{
    return main->lgfromstart + (main->type == TR_STR ? toStart : toStart * main->radius);
}

void indexRows(tTrack *track)
{
    mains.assign(track->nseg, nullptr);
    for (std::vector<int> &side : besides)
        side.assign(track->nseg, -1);
    tTrackSeg *seg = track->seg;
    for (int i = 0; i < track->nseg; i++, seg = seg->next)
    {
        if (seg->id < 0 || seg->id >= track->nseg)
            continue;
        mains[seg->id] = seg;
        for (size_t e = 0; e < edges.size(); e++)
        {
            const Edge &edge = edges[e];
            if (seg->lgfromstart + seg->length <= edge.rows.front().distance || seg->lgfromstart >= edge.rows.back().distance)
                continue;
            besides[sideIndex(edge.sign)][seg->id] = (int)e;
            addGrounds(track, seg, edge);
        }
    }
}

double lateralOf(const tTrackSeg *main, const tTrkLocPos &p)
{
    const double half = main->width / 2;
    if (p.seg->type2 == TR_MAIN)
        return p.toRight - half;
    const int sign = p.seg->type2 == TR_LBORDER || p.seg->type2 == TR_LSIDE ? 1 : -1;
    const double inner = sign > 0 ? p.toRight : RtTrackGetWidth(p.seg, p.toStart) - p.toRight;
    const tTrackSeg *border = besideRoad(main, sign);
    const bool outermost = p.seg->type2 == TR_LSIDE || p.seg->type2 == TR_RSIDE;
    const double before = outermost && border && border->type2 != p.seg->type2 ? border->width : 0.0;
    return sign * (half + before + inner);
}

bool rowAt(const Edge &edge, double distance, Row &out)
{
    const std::vector<Row> &rows = edge.rows;
    if (distance < rows.front().distance || distance > rows.back().distance)
        return false;
    size_t k = std::upper_bound(rows.begin(), rows.end(), distance, [](double d, const Row &row) { return d < row.distance; }) - rows.begin();
    k = std::min(std::max(k, (size_t)1), rows.size() - 1);
    const Row &a = rows[k - 1];
    const Row &b = rows[k];
    const double t = (distance - a.distance) / (b.distance - a.distance);
    const auto mix = [t](double from, double to) { return from + (to - from) * t; };
    out = {distance, mix(a.edge, b.edge), mix(a.near, b.near), mix(a.far, b.far), mix(a.rise, b.rise), mix(a.paved, b.paved)};
    return true;
}

bool placeOf(const tTrkLocPos &p, Place &out)
{
    if (edges.empty() || !p.seg || p.seg->id < 0 || p.seg->id >= (int)mains.size())
        return false;
    const tTrackSeg *main = mains[p.seg->id];
    if (!main || (besides[0][p.seg->id] < 0 && besides[1][p.seg->id] < 0))
        return false;
    const double lateral = lateralOf(main, p);
    const int sign = lateral >= 0 ? 1 : -1;
    const int found = besides[sideIndex(sign)][p.seg->id];
    if (found < 0 || !rowAt(edges[found], along(main, p.toStart), out.row))
        return false;
    out.edge = &edges[found];
    out.lateral = lateral;
    out.beyond = sign * lateral - out.row.edge;
    return true;
}

bool onKerb(const Place &place)
{
    return place.edge->kerb && place.row.far > place.row.near && place.beyond >= place.row.near && place.beyond <= place.row.far;
}
}

void sdRoadEdgeInit(tTrack *track)
{
    for (tTrackSeg *seg : owned)
        free(seg);
    owned.clear();
    for (auto &side : grounds)
        side.clear();
    edges.clear();
    mains.clear();
    readEdges(track);
    if (!edges.empty())
        indexRows(track);
}

bool sdRoadEdgeSurface(tTrkLocPos *p, bool (*gravelAt)(double distance, double lateral))
{
    Place place;
    if (!placeOf(*p, place))
        return false;
    const int sign = place.edge->sign;
    const tTrackSeg *seg = mains[p->seg->id];
    while (seg && seg->type2 != p->seg->type2)
        seg = besideRoad(seg, sign);
    const auto own = grounds[sideIndex(sign)].find(seg);
    if (own == grounds[sideIndex(sign)].end())
        return false;
    const Grounds &ground = own->second;
    if (onKerb(place))
        p->seg = ground.kerb;
    else if (place.beyond <= std::max(place.row.paved, 0.0))
        p->seg = ground.road;
    else
        p->seg = gravelAt(place.row.distance, place.lateral) ? ground.gravel : ground.verge;
    return true;
}

double sdRoadEdgeRise(const tTrkLocPos *p)
{
    Place place;
    if (!placeOf(*p, place) || !onKerb(place))
        return 0.0;
    const Row &row = place.row;
    return sdKerbRise(place.edge->kerb, (tdble)row.distance, (tdble)(place.beyond - row.near), (tdble)(row.far - row.near), (tdble)row.rise);
}

bool sdRoadEdgeAt(const tTrkLocPos &p, double *distance, double *lateral, double *room)
{
    Place place;
    if (!placeOf(p, place))
        return false;
    *distance = place.row.distance;
    *lateral = place.lateral;
    *room = -place.beyond;
    return true;
}
