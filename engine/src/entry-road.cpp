#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include <tgf.h>
#include <track.h>
#include <robottools.h>

#include "entry-road.h"
#include "game.h"

extern void ReadTrack4(tTrack *track, void *params, tRoadCam **cameras, int ext);
extern "C" void __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(tTrackSeg *seg, tdble x, tdble y, tTrkLocPos *p, int type);
extern "C" void __real__Z19RtTrackLocal2GlobalPK9TrkLocPosPfS2_i(const tTrkLocPos *p, tdble *x, tdble *y, int flag);

namespace
{
const char *const roadSection = "Entry Road";
const double cellMetres = 2.0;
const double cellReach = 16.0;
const double pastWall = 6.0;
const double islandHalf = 1.0;

struct Span
{
    double from, to;
    double at(double t) const
    {
        return from + (to - from) * t;
    }
};

struct Piece
{
    char kind[4];
    double length, arc;
    double heights[4];
    Span left, right, seam, lap, lateral, edge;
    int walled;
    double extra;
    tTrackSeg *seg, *beside;
};

std::vector<Piece> pieces;
std::vector<int> cells;
int columns = 0;
double cornerX = 0.0;
double cornerY = 0.0;
int firstId = 0;
double lapLength = 0.0;

void readPieces(void *params)
{
    char name[32];
    for (int entry = 0;; entry++)
    {
        snprintf(name, sizeof(name), "segments %03d", entry);
        const char *cursor = GfParmGetStr(params, roadSection, name, nullptr);
        if (!cursor)
            return;
        while (*cursor)
        {
            Piece piece = {};
            int used = 0;
            double *h = piece.heights;
            if (sscanf(cursor, "%3s", piece.kind) != 1)
                return;
            cursor += 4;
            if (sscanf(cursor, "%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%lf,%d%n", &piece.length, &piece.arc, &h[0], &h[1], &h[2], &h[3], &piece.left.from, &piece.left.to, &piece.right.from, &piece.right.to, &piece.seam.from, &piece.seam.to, &piece.lap.from, &piece.lap.to, &piece.lateral.from, &piece.lateral.to, &piece.edge.from, &piece.edge.to, &piece.walled, &used) != 19)
                return;
            if (piece.walled)
            {
                piece.seam = {piece.seam.from + islandHalf, piece.seam.to + islandHalf};
                piece.edge = {piece.edge.from - islandHalf, piece.edge.to - islandHalf};
            }
            pieces.push_back(piece);
            cursor += used;
            cursor += *cursor == ';';
        }
    }
}

std::string number(const char *name, double value)
{
    char text[96];
    snprintf(text, sizeof(text), "<attnum name=\"%s\" val=\"%.6f\"/>", name, value);
    return text;
}

std::string word(const char *name, const char *value)
{
    return std::string("<attstr name=\"") + name + "\" val=\"" + value + "\"/>";
}

std::string section(const std::string &name, const std::string &body)
{
    return "<section name=\"" + name + "\">" + body + "</section>";
}

std::string sideOf(const char *name, const Span &width, double half, bool walled)
{
    std::string side = name;
    return section(side + " Side", number("start width", width.from - half) + number("end width", width.to - half) + word("surface", "asphalt-lines")) + section(side + " Barrier", number("width", 0.5) + number("height", 1.0) + word("surface", "barrier") + word("style", walled ? "wall" : "no barrier"));
}

std::string shapeOf(const std::string &kind, double length, double arc)
{
    if (kind == "str")
        return word("type", "str") + number("lg", length);
    return word("type", kind.c_str()) + number("radius", length / arc) + number("arc", arc);
}

std::string described(void *params, double width)
{
    double lead = GfParmGetNum(params, roadSection, "lead arc", nullptr, 0.0f);
    double radius = GfParmGetNum(params, roadSection, "lead radius", nullptr, 10.0f);
    const Piece &first = pieces.front();
    std::string body = section("lead", shapeOf(lead > 0 ? "lft" : "rgt", radius * fabs(lead), fabs(lead)) + word("profil", "linear") + sideOf("Left", {width, width}, width / 2, false) + sideOf("Right", {width, width}, width / 2, false));
    for (size_t i = 0; i < pieces.size(); i++)
    {
        const Piece &p = pieces[i];
        char name[16];
        snprintf(name, sizeof(name), "e%03d", (int)i);
        std::string heights = number("z start left", p.heights[0]) + number("z start right", p.heights[1]) + number("z end left", p.heights[2]) + number("z end right", p.heights[3]);
        body += section(name, shapeOf(p.kind, p.length, p.arc) + heights + word("profil", "linear") + sideOf("Left", p.left, width / 2, true) + sideOf("Right", p.right, width / 2, p.walled));
    }
    std::string defaults;
    for (const char *side : {"Left", "Right"})
        defaults += section(std::string(side) + " Side", word("surface", "asphalt-lines") + word("banking type", "tangent")) + section(std::string(side) + " Border", number("width", 0.0) + word("surface", "asphalt-lines")) + section(std::string(side) + " Barrier", word("surface", "barrier"));
    return "<?xml version=\"1.0\"?><params name=\"entry-road\" type=\"param\" mode=\"mw\">" + section("Main Track", number("width", width) + word("surface", "asphalt-lines") + defaults + section("Track Segments", body)) + "</params>";
}

template <class Visit>
void eachPart(tTrackSeg *seg, Visit visit)
{
    visit(seg);
    for (tTrackSeg *side = seg->lside; side; side = side->lside)
        visit(side);
    for (tTrackSeg *side = seg->rside; side; side = side->rside)
        visit(side);
}

t3Dd startOf(const tTrackSeg *seg)
{
    const t3Dd &l = seg->vertex[TR_SL];
    const t3Dd &r = seg->vertex[TR_SR];
    return {(l.x + r.x) / 2, (l.y + r.y) / 2, (l.z + r.z) / 2};
}

tTrackSeg *besideAt(tTrack *track, double x, double y)
{
    tTrackSeg *best = track->seg;
    double nearest = INFINITY;
    tTrackSeg *seg = track->seg;
    for (int i = 0; i < track->nseg; i++, seg = seg->next)
    {
        t3Dd at = startOf(seg);
        double gap = hypot(at.x - x, at.y - y);
        if (gap < nearest)
        {
            nearest = gap;
            best = seg;
        }
    }
    return best;
}

void place(tTrack *track, tTrack *road, const t3Dd &origin, void *params)
{
    tTrackSeg *seg = road->seg->next->next;
    t3Dd at = startOf(seg);
    double dx = origin.x + GfParmGetNum(params, roadSection, "x", nullptr, 0.0f) - at.x;
    double dy = origin.y + GfParmGetNum(params, roadSection, "y", nullptr, 0.0f) - at.y;
    double dz = origin.z + (pieces.front().heights[0] + pieces.front().heights[1]) / 2 - at.z;
    for (size_t i = 0; i < pieces.size(); i++, seg = seg->next)
    {
        Piece &piece = pieces[i];
        piece.seg = seg;
        eachPart(seg, [&](tTrackSeg *part) {
            for (t3Dd &v : part->vertex)
            {
                v.x += (tdble)dx;
                v.y += (tdble)dy;
                v.z += (tdble)dz;
            }
            part->center.x += (tdble)dx;
            part->center.y += (tdble)dy;
            part->id = firstId + (int)i;
            part->lgfromstart = (tdble)piece.lap.from;
            part->raceInfo = TR_NORMAL;
        });
        t3Dd middle = startOf(seg);
        piece.beside = besideAt(track, middle.x, middle.y);
    }
    pieces.back().seg->next = pieces.back().beside->next;
    pieces.front().seg->prev = pieces.front().beside->prev;
}

void indexCells()
{
    double farX = -INFINITY;
    double farY = -INFINITY;
    cornerX = cornerY = INFINITY;
    for (const Piece &piece : pieces)
    {
        t3Dd at = startOf(piece.seg);
        cornerX = std::min(cornerX, at.x - cellReach);
        cornerY = std::min(cornerY, at.y - cellReach);
        farX = std::max(farX, at.x + cellReach);
        farY = std::max(farY, at.y + cellReach);
    }
    columns = (int)ceil((farX - cornerX) / cellMetres);
    int rows = (int)ceil((farY - cornerY) / cellMetres);
    cells.assign((size_t)columns * rows, -1);
    for (int row = 0; row < rows; row++)
        for (int column = 0; column < columns; column++)
        {
            double x = cornerX + (column + 0.5) * cellMetres;
            double y = cornerY + (row + 0.5) * cellMetres;
            double nearest = cellReach;
            for (size_t i = 0; i < pieces.size(); i++)
            {
                t3Dd at = startOf(pieces[i].seg);
                double gap = hypot(at.x - x, at.y - y);
                if (gap >= nearest)
                    continue;
                nearest = gap;
                cells[(size_t)row * columns + column] = (int)i;
            }
        }
}

double shareOf(const Piece &piece, const tTrkLocPos &p)
{
    double along = piece.seg->type == TR_STR ? p.toStart : p.toStart * piece.seg->radius;
    return std::max(0.0, std::min(1.0, along / piece.length));
}

const Piece *pieceAt(double distance)
{
    if (pieces.empty() || distance < pieces.front().lap.from || distance >= pieces.back().lap.to)
        return nullptr;
    auto found = std::upper_bound(pieces.begin(), pieces.end(), distance, [](double d, const Piece &piece) { return d < piece.lap.to; });
    return found == pieces.end() ? nullptr : &*found;
}

double shareAt(const Piece &piece, double distance)
{
    return (distance - piece.lap.from) / (piece.lap.to - piece.lap.from);
}

bool holds(const Piece &piece, double t, double lateral)
{
    return lateral >= piece.edge.at(t);
}

double extraAt(double ahead)
{
    if (ahead <= 0.0)
        return 0.0;
    const Piece *piece = pieceAt(pieces.front().lap.from + ahead);
    const Piece &last = piece ? *piece : pieces.back();
    double t = piece ? shareAt(last, pieces.front().lap.from + ahead) : 1.0;
    return last.extra + (last.lap.to - last.lap.from - last.length) * t;
}
}

void sdEntryRoadInit(tTrack *track)
{
    pieces.clear();
    cells.clear();
    readPieces(track->params);
    if (pieces.empty())
        return;
    lapLength = track->length;
    firstId = track->nseg;
    double width = GfParmGetNum(track->params, roadSection, "width", nullptr, 3.0f);
    std::string text = described(track->params, width);
    tTrack *road = (tTrack *)calloc(1, sizeof(tTrack));
    road->params = GfParmReadBuf(text.data());
    road->surfaces = track->surfaces;
    tRoadCam *cameras = nullptr;
    ReadTrack4(road, road->params, &cameras, 0);
    t3Dd origin = startOf(track->seg->next);
    place(track, road, origin, track->params);
    double extra = 0.0;
    for (Piece &piece : pieces)
    {
        piece.extra = extra;
        extra += piece.lap.to - piece.lap.from - piece.length;
    }
    indexCells();
    sdObstacleFixed(origin.x + GfParmGetNum(track->params, roadSection, "nose x", nullptr, 0.0f), origin.y + GfParmGetNum(track->params, roadSection, "nose y", nullptr, 0.0f), GfParmGetNum(track->params, roadSection, "nose radius", nullptr, 0.0f));
}

bool sdEntryRoadSpans(double distance)
{
    return pieceAt(distance) != nullptr;
}

double sdEntryRoadEdge(double distance)
{
    const Piece *piece = pieceAt(distance);
    if (!piece)
        return 0.0;
    return piece->edge.at(shareAt(*piece, distance));
}

bool sdEntryRoadSegment(const tTrackSeg *seg)
{
    return !pieces.empty() && seg && seg->id >= firstId;
}

std::vector<tTrackSeg *> sdEntryRoadSegments()
{
    std::vector<tTrackSeg *> list;
    for (const Piece &piece : pieces)
        eachPart(piece.seg, [&](tTrackSeg *part) { list.push_back(part); });
    return list;
}

bool sdEntryRoadLocal(tdble x, tdble y, tTrkLocPos *p, int type)
{
    if (cells.empty())
        return false;
    int column = (int)floor((x - cornerX) / cellMetres);
    int row = (int)floor((y - cornerY) / cellMetres);
    if (column < 0 || column >= columns || row < 0 || row >= (int)cells.size() / columns)
        return false;
    int near = cells[(size_t)row * columns + column];
    if (near < 0)
        return false;
    tTrkLocPos here;
    __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(pieces[near].seg, x, y, &here, TR_LPOS_MAIN);
    if (!sdEntryRoadSegment(here.seg))
        return false;
    const Piece &piece = pieces[here.seg->id - firstId];
    double t = shareOf(piece, here);
    if (here.toMiddle > piece.left.at(t) + pastWall || here.toMiddle < -piece.seam.at(t))
        return false;
    __real__Z19RtTrackGlobal2LocalP8trackSegffP9TrkLocPosi(here.seg, x, y, p, type);
    if (type != TR_LPOS_SEGMENT)
        p->toMiddle += (tdble)piece.lateral.at(t);
    return true;
}

tTrackSeg *sdEntryRoadBeside(tTrackSeg *seg)
{
    return sdEntryRoadSegment(seg) ? pieces[seg->id - firstId].beside : seg;
}

bool sdEntryRoadPlace(double distance, double lateral, tTrkLocPos *p)
{
    const Piece *piece = pieceAt(distance);
    if (!piece)
        return false;
    double t = shareAt(*piece, distance);
    if (!holds(*piece, t, lateral))
        return false;
    tTrackSeg *seg = piece->seg;
    double offset = lateral - piece->lateral.at(t);
    p->seg = seg;
    p->type = TR_LPOS_MAIN;
    p->toStart = (tdble)(seg->type == TR_STR ? t * piece->length : t * seg->arc);
    p->toMiddle = (tdble)lateral;
    p->toRight = (tdble)(seg->width / 2 + offset);
    p->toLeft = (tdble)(seg->width / 2 - offset);
    return true;
}

double sdEntryRoadStretch(const tTrkLocPos &p)
{
    if (!sdEntryRoadSegment(p.seg))
        return 0.0;
    const Piece &piece = pieces[p.seg->id - firstId];
    return (piece.lap.to - piece.lap.from - piece.length) * shareOf(piece, p);
}

double sdEntryRoadScale(double distance, double lateral)
{
    const Piece *piece = pieceAt(distance);
    if (!piece || !holds(*piece, shareAt(*piece, distance), lateral))
        return 1.0;
    return (piece->lap.to - piece->lap.from) / piece->length;
}

double sdEntryRoadExtra(double from, double run)
{
    if (pieces.empty())
        return 0.0;
    double ahead = remainder(from - pieces.front().lap.from, lapLength);
    return extraAt(ahead + run) - extraAt(ahead);
}

extern "C" void __wrap__Z19RtTrackLocal2GlobalPK9TrkLocPosPfS2_i(const tTrkLocPos *p, tdble *x, tdble *y, int flag)
{
    if (flag != TR_TOMIDDLE || !sdEntryRoadSegment(p->seg))
        return __real__Z19RtTrackLocal2GlobalPK9TrkLocPosPfS2_i(p, x, y, flag);
    const Piece &piece = pieces[p->seg->id - firstId];
    tTrkLocPos own = *p;
    own.toMiddle -= (tdble)piece.lateral.at(shareOf(piece, *p));
    __real__Z19RtTrackLocal2GlobalPK9TrkLocPosPfS2_i(&own, x, y, flag);
}
