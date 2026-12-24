#include <algorithm>
#include <cmath>
#include <ctime>
#include <vector>
#include <emscripten/emscripten.h>

#include "sim.h"
#include "ai.h"
#include "entry-road.h"
#include "game.h"

extern "C" struct tm *__real_gmtime_r(const time_t *clock, struct tm *date);

namespace
{

const time_t raceDay = 1794744000;

const double wetRate = 1.0 / 90.0;
const double drainRate = 1.0 / 600.0;
const double clearPerPass = 0.0048;
const double minimumTraffic = 6.0;
const double lineHalfWidth = 1.0;
const double lineBlend = 1.2;
const double rainLevels = 3.0;
const double slickLimit = 0.16;
const double interLimit = 0.55;
const double rampSeconds = 90.0;
const double forecastStep = 300.0;
const int forecastPoints = 6;
const double futureStep = 5.0;

struct Shift
{
    double at;
    double rain;
};

bool dynamicMode = false;
std::vector<Shift> timeline;
double staticRain = 0;
double rain = 0;
double lineWater = 0;
double offWater = 0;
double weatherClock = 0;

double clamp01(double value)
{
    return std::max(0.0, std::min(1.0, value));
}

double rainAt(double t)
{
    if (!dynamicMode || timeline.empty())
        return staticRain;
    double from = timeline.front().rain;
    double target = from;
    double began = 0;
    for (size_t i = 1; i < timeline.size() && t >= timeline[i].at; i++)
    {
        from += (target - from) * clamp01((timeline[i].at - began) / rampSeconds);
        target = timeline[i].rain;
        began = timeline[i].at;
    }
    return from + (target - from) * clamp01((t - began) / rampSeconds);
}

double settle(double water, double target, double dt)
{
    double rate = target > water ? wetRate : drainRate;
    return water + (target - water) * std::min(1.0, rate * dt);
}

double passRate(tSituation *s)
{
    double length = ReInfo->track->length;
    double passes = 0;
    for (int i = 0; i < s->_ncars; i++)
        if ((s->cars[i]->_state & RM_CAR_STATE_NO_SIMU) == 0)
            passes += std::max(0.0, (double)s->cars[i]->_speed_x) / length;
    double floor = minimumTraffic * 60.0 / length;
    return std::max(passes, floor);
}

double roadDistance(const tTrkLocPos &pos)
{
    return pos.seg->lgfromstart + (pos.seg->type == TR_STR ? pos.toStart : pos.toStart * pos.seg->radius) + sdEntryRoadStretch(pos);
}

}

double sdWeatherLineShare(double offset)
{
    return clamp01((lineHalfWidth + lineBlend - fabs(offset)) / lineBlend);
}

namespace
{

double lineShare(double distance, double toMiddle)
{
    double line = 0;
    if (!sdAiLineLateral(distance, &line))
        return 0;
    return sdWeatherLineShare(toMiddle - line);
}

}

void sdWeatherReset()
{
    tTrackLocalInfo &local = ReInfo->track->local;
    staticRain = clamp01(local.rain / rainLevels);
    weatherClock = 0;
    rain = rainAt(0);
    double start = dynamicMode ? rain : clamp01(local.water / rainLevels);
    lineWater = offWater = start;
}

void sdWeatherStep(tSituation *s, double dt)
{
    weatherClock += dt;
    rain = rainAt(weatherClock);
    double cleared = clearPerPass * passRate(s) * dt;
    lineWater = std::max(0.0, settle(lineWater, rain, dt) - cleared * lineWater);
    offWater = settle(offWater, rain, dt);
}

double sdWeatherWaterAt(double distance, double toMiddle)
{
    double share = lineShare(distance, toMiddle);
    return offWater + (lineWater - offWater) * share;
}

double sdWeatherWheelWater(tCarElt *car, int wheel)
{
    const tCar &sim = SimCarTable[car->index];
    if (!sim.trkPos.seg)
        return offWater;
    tTrkLocPos pos;
    RtTrackGlobal2Local(sim.trkPos.seg, sim.wheel[wheel].pos.x, sim.wheel[wheel].pos.y, &pos, TR_LPOS_MAIN);
    return sdWeatherWaterAt(roadDistance(pos), pos.toMiddle);
}

double sdWeatherCarWater(tCarElt *car)
{
    double total = 0;
    for (int i = 0; i < 4; i++)
        total += sdWeatherWheelWater(car, i);
    return total / 4.0;
}

double sdWeatherFutureLine(double seconds)
{
    double water = lineWater;
    for (double t = 0; t < seconds; t += futureStep)
        water = settle(water, rainAt(weatherClock + t), futureStep);
    return water;
}

bool sdWeatherLowGrip()
{
    return lineWater >= slickLimit;
}

bool sdWeatherWetCompound(int compound)
{
    return compound >= 3;
}

int sdWeatherIdealCompound(double water, int dryChoice)
{
    if (water >= interLimit)
        return 4;
    if (water >= slickLimit)
        return 3;
    return dryChoice;
}

extern "C" {

struct tm *__wrap_gmtime_r(const time_t *, struct tm *date)
{
    return __real_gmtime_r(&raceDay, date);
}

struct tm *__wrap_gmtime(const time_t *)
{
    static struct tm date;
    return __real_gmtime_r(&raceDay, &date);
}

EMSCRIPTEN_KEEPALIVE void sdWeatherConfigure(int dynamic, double startLevel)
{
    dynamicMode = dynamic != 0;
    timeline.clear();
    if (dynamicMode)
        timeline.push_back({0, clamp01(startLevel / rainLevels)});
}

EMSCRIPTEN_KEEPALIVE void sdWeatherShift(double at, double level)
{
    if (dynamicMode && at > 0 && (timeline.empty() || at > timeline.back().at))
        timeline.push_back({at, clamp01(level / rainLevels)});
}

EMSCRIPTEN_KEEPALIVE void sdWeatherSet(double rainNow, double line, double off)
{
    dynamicMode = false;
    staticRain = rain = clamp01(rainNow);
    lineWater = clamp01(line);
    offWater = clamp01(off);
}

EMSCRIPTEN_KEEPALIVE void sdWeatherInfo(double *out)
{
    out[0] = rain;
    out[1] = lineWater;
    out[2] = offWater;
    out[3] = sdWeatherCarWater(ReInfo->s->cars[sdViewCar()]);
    out[4] = weatherClock;
    out[5] = slickLimit;
    out[6] = interLimit;
    for (int i = 0; i < forecastPoints; i++)
        out[7 + i] = rainAt(weatherClock + (i + 1) * forecastStep);
}

}
