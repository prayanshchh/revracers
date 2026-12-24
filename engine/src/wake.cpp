#include <algorithm>
#include <cmath>
#include <vector>
#include <emscripten/emscripten.h>

#include "sim.h"
#include "entry-road.h"
#include "game.h"

extern "C" void __real__Z13SimAeroUpdateP4tCarP9Situation(tCar *car, tSituation *s);
extern "C" void __real__Z13SimWingUpdateP4tCariP9Situation(tCar *car, int index, tSituation *s);

namespace
{
const double dirtyCap = 0.30;
const double dirtyAt = 2.0;
const double dirtyFadeFrom = 80.0;
const double dirtyFadeTo = 200.0;
const double towCap = 0.30;
const double towAtTen = 0.18;
const double towPower = 0.8;
const double towFadeFrom = 150.0;
const double towFadeTo = 300.0;
const double pushMost = 0.02;
const double pushTouch = 5.3;
const double pushFall = 5.0;
const double pushReach = 30.0;
const double frontShare = 1.4;
const double rearShare = 0.75;
const double carWidth = 1.9;
const double downWidth = 0.20 * carWidth;
const double dragWidth = 0.35 * carWidth;
const double sampleEvery = 0.05;
const int samples = 160;
const double wakeSpeed = 10.0;
const double maxRatio = 1.25;
const double teleportJump = 25.0;
const double followEvery = 0.01;

struct Sample
{
    double along;
    float lateral;
    float speed;
};

struct Trail
{
    Sample ring[samples];
    int head = -1;
    int count = 0;
    double along = 0.0;
    double lastDistance = 0.0;
    double lateral = 0.0;
    double speed = 0.0;
    double sinceSample = 0.0;
    bool started = false;
    bool active = false;
};

struct Air
{
    double drag = 1.0;
    double front = 1.0;
    double rear = 1.0;
    double tow = 0.0;
    double dirty = 0.0;
    double push = 0.0;
    double gap = -1.0;
    double offset = 0.0;
};

std::vector<Trail> trails;
std::vector<Air> air;
double trackLength = 1.0;
double sinceFollow = followEvery;

double fade(double from, double to, double d)
{
    double t = std::max(0.0, std::min(1.0, (d - from) / (to - from)));
    return 1.0 - t * t * (3.0 - 2.0 * t);
}

double dirtyLoss(double d)
{
    return std::min(dirtyCap, dirtyAt / std::max(d, 1.0)) * fade(dirtyFadeFrom, dirtyFadeTo, d);
}

double towCut(double d)
{
    return std::min(towCap, towAtTen * std::pow(std::max(d, 1.0) / 10.0, -towPower)) * fade(towFadeFrom, towFadeTo, d);
}

double pushCut(double d)
{
    return d < pushReach ? pushMost * std::min(1.0, std::exp(-(d - pushTouch) / pushFall)) : 0.0;
}

double across(double offset, double width, double d)
{
    double sigma = width * std::cbrt(std::max(d, 1.0) / 10.0);
    double x = offset / sigma;
    return std::exp(-0.5 * x * x);
}

double wrapHalf(double d)
{
    d = std::fmod(d, trackLength);
    if (d > trackLength / 2)
        d -= trackLength;
    if (d < -trackLength / 2)
        d += trackLength;
    return d;
}

double wrapAhead(double d)
{
    d = std::fmod(d, trackLength);
    return d < 0 ? d + trackLength : d;
}

double distanceOf(const tCarElt *car)
{
    const tTrkLocPos &p = car->_trkPos;
    return p.seg->lgfromstart + (p.seg->type == TR_STR ? p.toStart : p.toStart * p.seg->radius) + sdEntryRoadStretch(p);
}

const Sample &nth(const Trail &t, int back)
{
    return t.ring[((t.head - back) % samples + samples) % samples];
}

bool trailAt(const Trail &t, double along, double *lateral, double *speed)
{
    if (along >= t.along)
    {
        *lateral = t.lateral;
        *speed = t.speed;
        return true;
    }
    if (t.count == 0 || nth(t, t.count - 1).along > along)
        return false;
    int newer = -1;
    int older = t.count - 1;
    while (older - newer > 1)
    {
        int mid = (newer + older) / 2;
        if (nth(t, mid).along > along)
            newer = mid;
        else
            older = mid;
    }
    const Sample &a = nth(t, older);
    double laterNear = newer < 0 ? t.lateral : nth(t, newer).lateral;
    double speedNear = newer < 0 ? t.speed : nth(t, newer).speed;
    double alongNear = newer < 0 ? t.along : nth(t, newer).along;
    double span = alongNear - a.along;
    double k = span > 1e-6 ? (along - a.along) / span : 0.0;
    *lateral = a.lateral + k * (laterNear - a.lateral);
    *speed = a.speed + k * (speedNear - a.speed);
    return true;
}

void track(Trail &t, const tCarElt *car, double dt)
{
    double distance = distanceOf(car);
    double speed = SimCarTable[car->index].DynGC.vel.x;
    if (!t.started)
    {
        t.started = true;
        t.along = distance;
        t.count = 0;
        t.head = -1;
        t.sinceSample = sampleEvery;
    }
    else
    {
        double step = wrapHalf(distance - t.lastDistance);
        if (std::fabs(step) > teleportJump + std::fabs(speed) * dt)
        {
            t.count = 0;
            t.head = -1;
            t.sinceSample = sampleEvery;
        }
        t.along += step;
    }
    t.lastDistance = distance;
    t.lateral = car->_trkPos.toMiddle;
    t.speed = speed;
    t.active = (car->_state & RM_CAR_STATE_NO_SIMU) == 0;
    t.sinceSample += dt;
    if (t.sinceSample >= sampleEvery)
    {
        t.sinceSample = 0.0;
        t.head = (t.head + 1) % samples;
        t.ring[t.head] = {t.along, (float)t.lateral, (float)t.speed};
        t.count = std::min(samples, t.count + 1);
    }
}

void follow(int follower, int count)
{
    const Trail &me = trails[follower];
    Air &a = air[follower];
    if (!me.active || me.speed < wakeSpeed)
        return;
    double furthest = std::max(towFadeTo, dirtyFadeTo);
    for (int j = 0; j < count; j++)
    {
        if (j == follower || !trails[j].active)
            continue;
        const Trail &leader = trails[j];
        double d = wrapAhead(leader.lastDistance - me.lastDistance);
        if (d > furthest)
            continue;
        double lateral, speed;
        if (!trailAt(leader, leader.along - d, &lateral, &speed) || speed < wakeSpeed)
            continue;
        double offset = me.lateral - lateral;
        double ratio = std::min(maxRatio, speed / me.speed);
        double tow = towCut(d) * across(offset, dragWidth, d) * ratio;
        double dirty = dirtyLoss(d) * across(offset, downWidth, d) * ratio;
        if (dirty > a.dirty || (a.dirty <= 0.0 && tow > a.tow))
        {
            a.gap = d;
            a.offset = offset;
        }
        a.tow = std::max(a.tow, tow);
        a.dirty = std::max(a.dirty, dirty);
        if (leader.speed >= wakeSpeed)
            air[j].push = std::max(air[j].push, pushCut(d) * across(me.lateral - leader.lateral, dragWidth, d));
    }
}

void settle(Air &a)
{
    a.drag = (1.0 - std::min(0.9, a.tow)) * (1.0 - std::min(0.5, a.push));
    a.front = 1.0 - std::min(0.9, a.dirty * frontShare);
    a.rear = 1.0 - std::min(0.9, a.dirty * rearShare);
}

const Air calm{};

const Air &airOf(int index)
{
    return index >= 0 && index < (int)air.size() ? air[index] : calm;
}
}

void sdWakeReset(tTrack *track, int cars)
{
    trackLength = track ? std::max(1.0, (double)track->length) : 1.0;
    trails.assign(std::max(0, cars), Trail{});
    air.assign(std::max(0, cars), Air{});
    sinceFollow = followEvery;
}

void sdWakeStep(tSituation *s, double dt)
{
    int count = std::min(s->_ncars, (int)trails.size());
    for (int i = 0; i < count; i++)
        track(trails[i], s->cars[i], dt);
    sinceFollow += dt;
    if (sinceFollow + 1e-9 < followEvery)
        return;
    sinceFollow = 0.0;
    for (int i = 0; i < count; i++)
        air[i] = Air{};
    for (int i = 0; i < count; i++)
        follow(i, count);
    for (int i = 0; i < count; i++)
        settle(air[i]);
}

extern "C" void __wrap__Z13SimAeroUpdateP4tCarP9Situation(tCar *car, tSituation *s)
{
    __real__Z13SimAeroUpdateP4tCarP9Situation(car, s);
    const Air &a = airOf(car->carElt->index);
    double damage = car->options->aero_damage ? 1.0 + car->dammage / 10000.0 : 1.0;
    car->aero.drag = (tdble)(-SIGN(car->DynGC.vel.x) * car->aero.CdBody * car->airSpeed2 * damage * a.drag);
    car->aero.lift[0] = (tdble)(car->aero.lift[0] * a.front);
    car->aero.lift[1] = (tdble)(car->aero.lift[1] * a.rear);
}

extern "C" void __wrap__Z13SimWingUpdateP4tCariP9Situation(tCar *car, int index, tSituation *s)
{
    __real__Z13SimWingUpdateP4tCariP9Situation(car, index, s);
    const Air &a = airOf(car->carElt->index);
    car->wing[index].forces.x = (tdble)(car->wing[index].forces.x * a.drag);
    car->wing[index].forces.z = (tdble)(car->wing[index].forces.z * (index == 0 ? a.front : a.rear));
}

double sdWakeDownforce(int index)
{
    const Air &a = airOf(index);
    return std::min(a.front, a.rear);
}

extern "C" EMSCRIPTEN_KEEPALIVE void sdWakeInfo(int index, double *out)
{
    const Air &a = airOf(index);
    out[0] = a.drag;
    out[1] = a.front;
    out[2] = a.rear;
    out[3] = a.gap;
    out[4] = a.offset;
    if (index < 0 || index >= (int)air.size())
        return;
    const tCar &car = SimCarTable[index];
    out[5] = -(car.aero.drag + car.wing[0].forces.x + car.wing[1].forces.x);
    out[6] = -(car.aero.lift[0] + car.wing[0].forces.z);
    out[7] = -(car.aero.lift[1] + car.wing[1].forces.z);
}
