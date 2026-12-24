#include <cstdint>
#include <cstring>
#include <unordered_map>
#include <vector>
#include <emscripten/emscripten.h>

#include <car.h>
#include <raceman.h>
#include <track.h>

#include "entry-road.h"
#include "game.h"
#include "sim.h"

namespace
{

const int segmentSlots = 11;
const uint64_t hashSeed = 1469598103934665603ULL;
const uint64_t hashPrime = 1099511628211ULL;

std::vector<tTrackSeg *> segments;
std::unordered_map<const tTrackSeg *, int32_t> segmentIds;
const tTrack *indexedTrack = nullptr;

tCarElt eltScratch;
tCar carScratch;
const tCarElt blankElt = {};
const tCar blankCar = {};
const tReCarInfo blankInfo = {};

void addSegment(tTrackSeg *seg)
{
    if (segmentIds.count(seg))
        return;
    segmentIds[seg] = (int32_t)segments.size();
    segments.push_back(seg);
}

void indexTrack()
{
    tTrack *track = ReInfo->track;
    if (indexedTrack == track)
        return;
    indexedTrack = track;
    segments.clear();
    segmentIds.clear();
    tTrackSeg *seg = track->seg;
    for (int i = 0; i < track->nseg; i++, seg = seg->next)
    {
        addSegment(seg);
        for (int side = 0; side < 2; side++)
            for (tTrackSeg *edge = seg->side[side]; edge; edge = edge->side[side])
                addSegment(edge);
    }
    for (tTrackSeg *seg : sdEntryRoadSegments())
        addSegment(seg);
}

int32_t segmentId(const tTrackSeg *seg)
{
    if (!seg)
        return -1;
    auto found = segmentIds.find(seg);
    return found == segmentIds.end() ? -1 : found->second;
}

tTrackSeg *segmentAt(int32_t id)
{
    return id >= 0 && id < (int32_t)segments.size() ? segments[id] : nullptr;
}

void keepEltLinks(tCarElt &to, const tCarElt &from)
{
    to.index = from.index;
    to.race.bestSplitTime = from.race.bestSplitTime;
    to.race.curSplitTime = from.race.curSplitTime;
    to.race.bestLapTimeAtTrackPosition = from.race.bestLapTimeAtTrackPosition;
    to.race.currLapTimeAtTrackPosition = from.race.currLapTimeAtTrackPosition;
    to.race.pit = from.race.pit;
    to.race.penaltyList = from.race.penaltyList;
    to.priv.paramsHandle = from.priv.paramsHandle;
    to.priv.carHandle = from.priv.carHandle;
    to.priv.memoryPool = from.priv.memoryPool;
    for (int i = 0; i < NR_DI_INSTANT; i++)
        to.priv.dashboardInstant[i].setup = from.priv.dashboardInstant[i].setup;
    for (int i = 0; i < NR_DI_REQUEST; i++)
        to.priv.dashboardRequest[i].setup = from.priv.dashboardRequest[i].setup;
    to.ctrl.setupChangeCmd = from.ctrl.setupChangeCmd;
    to.robot = from.robot;
    to.next = from.next;
    to.pub.trkPos.seg = from.pub.trkPos.seg;
    for (int i = 0; i < 4; i++)
        to.priv.wheel[i].seg = from.priv.wheel[i].seg;
}

void keepCarLinks(tCar &to, const tCar &from)
{
    to.ctrl = from.ctrl;
    to.params = from.params;
    to.carElt = from.carElt;
    to.preCtrl.setupChangeCmd = from.preCtrl.setupChangeCmd;
    for (int d = 0; d < 3; d++)
        for (int k = 0; k < 2; k++)
        {
            to.transmission.differential[d].inAxis[k] = from.transmission.differential[d].inAxis[k];
            to.transmission.differential[d].outAxis[k] = from.transmission.differential[d].outAxis[k];
        }
    to.engine.curve.data = from.engine.curve.data;
    to.shape = from.shape;
    to.options = from.options;
    to.trkPos.seg = from.trkPos.seg;
    for (int i = 0; i < 4; i++)
        to.wheel[i].trkPos.seg = from.wheel[i].trkPos.seg;
}

void keepInfoLinks(tReCarInfo &to, const tReCarInfo &from)
{
    to.raceMsg = from.raceMsg;
    to.prevTrkPos.seg = from.prevTrkPos.seg;
}

void segmentsOf(int index, int32_t *ids)
{
    const tCarElt *elt = &ReInfo->carList[index];
    const tCar *car = &SimCarTable[index];
    ids[0] = segmentId(elt->pub.trkPos.seg);
    ids[1] = segmentId(car->trkPos.seg);
    ids[2] = segmentId(ReInfo->_reCarInfo[index].prevTrkPos.seg);
    for (int i = 0; i < 4; i++)
    {
        ids[3 + i] = segmentId(elt->priv.wheel[i].seg);
        ids[7 + i] = segmentId(car->wheel[i].trkPos.seg);
    }
}

void placeSegments(int index, const int32_t *ids)
{
    tCarElt *elt = &ReInfo->carList[index];
    tCar *car = &SimCarTable[index];
    elt->pub.trkPos.seg = segmentAt(ids[0]);
    car->trkPos.seg = segmentAt(ids[1]);
    ReInfo->_reCarInfo[index].prevTrkPos.seg = segmentAt(ids[2]);
    for (int i = 0; i < 4; i++)
    {
        elt->priv.wheel[i].seg = segmentAt(ids[3 + i]);
        car->wheel[i].trkPos.seg = segmentAt(ids[7 + i]);
    }
}

bool validCar(int index)
{
    return ReInfo && index >= 0 && index < ReInfo->s->_ncars;
}

void save(int index, SdStateOut &out)
{
    indexTrack();
    int32_t ids[segmentSlots];
    segmentsOf(index, ids);
    out.put(ids, sizeof(ids));
    eltScratch = ReInfo->carList[index];
    keepEltLinks(eltScratch, blankElt);
    eltScratch.index = index;
    __builtin_clear_padding(&eltScratch);
    out.put(&eltScratch, sizeof(tCarElt));
    const tCar &car = SimCarTable[index];
    carScratch = car;
    keepCarLinks(carScratch, blankCar);
    __builtin_clear_padding(&carScratch);
    out.put(&carScratch, sizeof(tCar));
    if (car.engine.curve.nbPts > 0)
        out.put(car.engine.curve.data, car.engine.curve.nbPts * sizeof(tEngineCurveElem));
    tReCarInfo info = ReInfo->_reCarInfo[index];
    keepInfoLinks(info, blankInfo);
    __builtin_clear_padding(&info);
    out.put(&info, sizeof(tReCarInfo));
    sdTyresSave(index, out);
    sdEnergySave(index, out);
    sdCarStatusSave(index, out);
    sdInputSave(index, out);
}

void load(int index, SdStateIn &in)
{
    indexTrack();
    int32_t ids[segmentSlots];
    in.get(ids, sizeof(ids));
    tCarElt *elt = &ReInfo->carList[index];
    in.get(&eltScratch, sizeof(tCarElt));
    keepEltLinks(eltScratch, *elt);
    memcpy(elt, &eltScratch, sizeof(tCarElt));
    tCar *car = &SimCarTable[index];
    in.get(&carScratch, sizeof(tCar));
    keepCarLinks(carScratch, *car);
    memcpy(car, &carScratch, sizeof(tCar));
    if (car->engine.curve.nbPts > 0)
        in.get(car->engine.curve.data, car->engine.curve.nbPts * sizeof(tEngineCurveElem));
    tReCarInfo info;
    in.get(&info, sizeof(tReCarInfo));
    keepInfoLinks(info, ReInfo->_reCarInfo[index]);
    memcpy(&ReInfo->_reCarInfo[index], &info, sizeof(tReCarInfo));
    placeSegments(index, ids);
    sdTyresLoad(index, in);
    sdEnergyLoad(index, in);
    sdCarStatusLoad(index, in);
    sdInputLoad(index, in);
}

void physicsSave(int index, SdStateOut &out)
{
    const tCar &car = SimCarTable[index];
    carScratch = car;
    keepCarLinks(carScratch, blankCar);
    __builtin_clear_padding(&carScratch);
    out.put(&carScratch, sizeof(tCar));
    if (car.engine.curve.nbPts > 0)
        out.put(car.engine.curve.data, car.engine.curve.nbPts * sizeof(tEngineCurveElem));
    sdTyresSave(index, out);
    sdEnergySave(index, out);
    sdCarStatusSave(index, out);
    sdInputSave(index, out);
}

uint64_t hashBytes(const std::vector<unsigned char> &bytes)
{
    uint64_t hash = hashSeed;
    for (unsigned char b : bytes)
        hash = (hash ^ b) * hashPrime;
    return hash;
}

void putHash(uint64_t hash, double *out)
{
    out[0] = (double)(uint32_t)hash;
    out[1] = (double)(uint32_t)(hash >> 32);
}

size_t stateSize(int index)
{
    SdStateOut out = {nullptr, 0};
    save(index, out);
    return out.size;
}

}

extern "C" {

EMSCRIPTEN_KEEPALIVE int sdCarStateSize(int index)
{
    return validCar(index) ? (int)stateSize(index) : -1;
}

EMSCRIPTEN_KEEPALIVE int sdCarStateRead(int index, unsigned char *out)
{
    if (!validCar(index))
        return -1;
    SdStateOut state = {out, 0};
    save(index, state);
    return (int)state.size;
}

EMSCRIPTEN_KEEPALIVE int sdCarStateWrite(int index, const unsigned char *in)
{
    if (!validCar(index))
        return -1;
    SdStateIn state = {in, 0};
    load(index, state);
    return (int)state.size;
}

EMSCRIPTEN_KEEPALIVE void sdCarStateHash(int index, double *out)
{
    out[0] = out[1] = 0;
    if (!validCar(index))
        return;
    std::vector<unsigned char> bytes(stateSize(index));
    SdStateOut state = {bytes.data(), 0};
    save(index, state);
    putHash(hashBytes(bytes), out);
}

EMSCRIPTEN_KEEPALIVE void sdCarPhysicsHash(int index, double *out)
{
    out[0] = out[1] = 0;
    if (!validCar(index))
        return;
    SdStateOut sized = {nullptr, 0};
    physicsSave(index, sized);
    std::vector<unsigned char> bytes(sized.size);
    SdStateOut state = {bytes.data(), 0};
    physicsSave(index, state);
    putHash(hashBytes(bytes), out);
}

EMSCRIPTEN_KEEPALIVE int sdCarStateAdopt(int index, const unsigned char *in)
{
    if (!validCar(index))
        return -1;
    tCarElt *elt = &ReInfo->carList[index];
    tCarElt kept = *elt;
    tReCarInfo info = ReInfo->_reCarInfo[index];
    SdStateIn state = {in, 0};
    load(index, state);
    elt->race = kept.race;
    elt->_state = kept._state;
    ReInfo->_reCarInfo[index] = info;
    return (int)state.size;
}

}
