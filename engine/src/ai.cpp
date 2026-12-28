#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <map>
#include <string>
#include <vector>
#include <emscripten/emscripten.h>

#include <tgf.h>
#include <robottools.h>

#include "sim.h"
#include "ai.h"
#include "entry-road.h"
#include "race-control.h"
#include "stewards.h"
#include "game.h"

namespace
{

const double previewTime = 0.075;
const double headingGain = 1.5;
const double stanleyGain = 6.0;
const double stanleySoft = 8.0;
const double yawDamping = 0.11;
const double gripFloor = 17.0;
const double gripAero = 0.006;
const double brakeFloor = 19.0;
const double brakeAero = 0.0034;
const double slowGrip = 8.0;
const double slowGripFade = 35.0;
const double raceManage = 0.97;
const double racePush = 1.0;
const double openingManage = 0.93;
const double openingPush = 0.98;
const double openingDefend = 0.6;
const double wetTrack = 0.05;
const double besideLine = 9.0;
const double overdrive = 0.025;
const double defendGap = 0.6;
const double defendEdge = 0.5;
const double defendFull = 0.2;
const double overlapMargin = 1.0;
const double fightHotMargin = 14.0;
const double hotBackOff = 0.12;
const double boostPush = 0.7;
const double squeezeRoom = 0.3;
const double squeezeLift = 0.985;
const double squeezeCrawl = 6.0;
const double besideAhead = 3.0;
const double bendAhead = 1.0;
const double bendHold = 0.5;
const double bendRadius = 60.0;
const double straightRadius = 90.0;
const double bendLeast = 0.001;
const int bendWindow = 8;
const int bendSmoothing = 4;
const double offLineCost = 0.9;
const double laneChangeCost = 1.0;
const double keepLaneMargin = 6.0;
const double commitTime = 0.6;
const double attackBonus = 28.0;
const double defendBonus = 30.0;
const double sampleStep = 2.0;
const double laneOffsets[] = {-9.0, -7.0, -5.0, -3.5, -2.0, 0.0, 2.0, 3.5, 5.0, 7.0, 9.0};
const int laneCount = sizeof(laneOffsets) / sizeof(laneOffsets[0]);
const int laneCentre = laneCount / 2;
const int laneSmoothing = 18;
const int laneWindow = 25;
const double edgeMargin = 1.15;
const double kerbUse = 0.8;
const double topSpeed = 105.0;
const double wakeWindow = 400.0;
const double wakeStep = 4.0;
const int wakeSamples = (int)(wakeWindow / wakeStep) + 1;
const double wakeEase = 0.25;
const double wakeIgnore = 0.995;
const double wakeEvery = 0.1;
const double wakeReplan = 0.02;
const int speedPasses = 3;
const int lineSmoothing = 3;
const double planPeriod = 0.06;
const int planSteps = 18;
const double planStep = 0.22;
const double accelModel = 9.0;
const double forecastAccel = 6.0;
const double stillSpeed = 10.0;
const double stillAccel = 1.0;
const double strickenSpeed = 12.0;
const double strickenHold = 3.0;
const double strickenGrace = 5.0;
const double passStopGap = 8.0;
const double passTouch = 1.0;
const double passLook = 3.0;
const double passLookMin = 60.0;
const double passClearance = 0.5;
const double passMoving = 0.4;
const double passMargin = 0.25;
const double passSpare = 1.0;
const double passRate = 4.2;
const double passBase = 16.0;
const double passGain = 10.0;
const double passDecel = 9.0;
const double passFloor = 6.0;
const double passTight = 0.35;
const double passCluster = 14.0;
const int passSteps = 6;
const double haltHold = 0.5;
const double wedgeHold = 2.5;
const double wedgeWait = 10.0;
const double tailStart = 0.8;
const double tailStop = 0.3;
const double tailBraking = 0.3;
const double tailSide = 0.3;
const double mirrorReach = 0.4;
const double racerClearance = 0.5;
const double levelRoom = 0.6;
const double lateDefend = 0.35;
const double markStep = 50.0;
const double gapWindow = 8.0;
const double gapJump = 0.5;
const double matchGain = 1.0;
const double matchFade = 0.05;
const double matchLost = 3.0;
const double crowdGap = 25.0;
const double humanFightShare = 2.0;
const double fightLineCost = 0.4;
const double coverInside = 1.5;
const double outsideShare = 0.6;
const double brakingMoveReach = 15.0;
const double brakingMoveCmd = 0.3;
const double yieldLift = 0.9;
const double racerYaw = 1.0;
const double racerSpeed = 6.0;
const double racerBeyond = 1.5;
const double offTrackSpeed = 26.0;
const double offTrackDamaged = 0.45;
const double limpLeak = 0.6;
const double limpGrip = 0.5;
const double limpLaneGrip = 0.8;
const double limpTopSpeed = 55.0;
const double firstLapCaution = 0.94;
const double firstLapDistance = 1100.0;
const double rivalWindowBehind = 70.0;
const double rivalWindowAhead = 220.0;
const double followGapBase = 1.0;
const double lateralClearance = 0.8;
const double hardClearance = 0.4;
const double longClearance = 1.2;
const double conflictSteps = 12;
const double slowCornerSpeed = 32.0;
const double slowCornerClearance = 1.2;
const double laneChangeRate = 4.2;
const double dodgeRate = 7.0;
const double wheelbase = 3.5;
const double steerRateLimit = 4.0;
const double absSlip = 0.14;
const double tcSlip = 0.10;
const double overdriveAbs = 0.03;
const double overdriveTc = 0.03;
const double pushRise = 0.5;
const double pushFall = 0.15;
const double fightGapAhead = 1.6;
const double fightGapBehind = 0.9;
const double attackFrom = 0.8;
const double attackFull = 0.3;
const double insideLateBrake = 1.02;
const double yieldLane = 5.0;
const double yieldLook = 220.0;
const double pushLapLineWeight = 3.0;
const double yieldSpeed = 0.965;
const double hotMargin = 6.0;
const double hotScale = 0.0035;
const double outLapSpeed = 0.84;
const double outLapFinalRun = 230.0;
const double outLapHoldFrom = 0.7;
const double outLapGapDistance = 320.0;
const double outLapHoldSpeed = 0.68;
const double pitPendingDistance = 160.0;
const double pitLateCall = 20.0;
const double pitLateOffset = 1.5;
const double pitLateShift = 1.0;
const double pitRampBefore = 60.0;
const double pitRampAfter = 25.0;
const double pitLaneAfter = 2.0;
const double gateAfter = 12.0;
const double limiterLead = 40.0;
const double roadLimiterLead = 12.0;
const double gateClear = 1.0;
const double wetRoadCare = 0.5;
const double wetQueueGap = 3.0;
const double approachCheck = 60.0;
const double approachSlope = 0.32;
const double laneJoin = 40.0;
const double stopRun = 34.0;
const double turnRun = 54.0;
const double boxStraight = 10.0;
const double garageApproach = 6.0;
const double openingRun = 30.0;
const double tightRun = 14.0;
const double tightStraight = 3.0;
const double busyBefore = 34.0;
const double busyFrom = 5.0;
const double boxRowHalf = 2.5;
const double busyAhead = 34.0;
const double releaseStraight = 8.6;
const double releaseRun = 26.0;
const double tightRelease = 13.0;
const double stopDecel = 7.0;
const double pitBraking = 26.0;
const double overlapRear = 0.3;
const double overlapBackOff = 0.94;
const double mergeFloor = 0.7;
const double pitClearance = 0.15;
const double pitEntryGrace = 15.0;
const double longMouth = 80.0;
const double mouthClear = 1.0;
const double fastLaneRamp = 40.0;
const double pitWallThin = 0.4;
const double approachClear = 0.2;
const int pitMergeSamples = 40;
const double pitMergeLook = 60.0;
const double pitMergeChord = 6.0;
const double boxChord = 2.0;
const int garageBays = 25;
const double openingLapTime = 45.0;
const double lineBlendTime = 4.0;
const double wetLineOff = 0.03;
const double lineBlendStep = 0.02;
const double crawlSpeed = 3.0;
const double crawlRivalSpeed = 1.5;
const double reverseClear = 9.0;
const double rejoinLook = 70.0;
const double rejoinWait = 2.5;
const double wrongWayFrom = 1.2;
const double turnedEnough = 0.5;
const double soakedSpin = 6.0;
const double soakedCircle = 8.0;
const double soakedSlow = 8.0;
const double soakedRough = 3.0;
const double crawlPatience = 3.0;
const double slideCatchFrom = 0.15;
const double slideCatchSpan = 0.15;
const double slideCatchGain = 1.2;
const double slideCatchSpeed = 5.0;
const double slowCornerFloor = 8.0;
const double launchRevs = 2.0;
const double stackGap = 9.0;
const double turnWarning = 90.0;
const double contestMargin = 10.0;
const double tailGap = 6.0;
const double pitGripFloor = 0.3;
const double soundGrip = 0.8;
const double pullSlow = 4.0;
const double pullFast = 10.0;
const double boxCareFull = 0.5;
const double pitSkew = 1.0;
const double pitStuckSpeed = 2.0;
const double pitStuckTime = 1.2;
const double pitReverseTime = 1.5;
const double pitTailClear = 3.0;
const double boxLeft = 6.5;
const double yieldBehind = 7.5;
const double clearPast = 6.0;
const double releaseMargin = 0.5;
const double releaseSettle = 0.25;
const double mergedLateral = 1.8;
const double yieldDecel = 6.0;
const double stopReach = 12.0;
const double humanReach = 5.0;
const double laneBand = 1.5;

struct PitLayout
{
    double entry, wallStart, wallEnd, exit, pitWall, shift, ramp, fastLane, speedLimit, boxLateral, garageStart, spacing, firstBay, side = 1.0;
    double deck = pitWallThin, deckStart = 0.0, deckEnd = 0.0, deckRamp = 1.0, shiftEnd = 0.0;
    double limitStart = 0.0, rampBefore = pitRampBefore, rampAfter = pitRampAfter, laneAfter = pitLaneAfter;
};

struct LaneSet
{
    std::vector<double> line;
    std::vector<double> kappa;
    std::vector<float> lateral[laneCount];
    std::vector<float> speed[laneCount];
};

struct TrackModel
{
    tTrack *track = nullptr;
    double length = 0;
    int count = 0;
    std::vector<tTrackSeg *> segments;
    std::vector<double> line;
    std::vector<double> rawLine;
    std::vector<double> openingRaw;
    LaneSet race;
    LaneSet opening;
    double blend = 1.0;
    std::vector<double> leftBound;
    std::vector<double> rightBound;
    std::vector<double> leftLimit;
    std::vector<double> rightLimit;
    std::vector<double> kappa;
    std::vector<double> bend;
    std::vector<double> centreKappa;
    std::vector<double> pitLateral;
    std::vector<double> gain;
    std::vector<double> openingGain;
    std::vector<float> laneLateral[laneCount];
    std::vector<float> laneSpeed[laneCount];
    std::vector<double> gridX;
    std::vector<double> gridY;
    std::vector<double> gridYaw;
    PitLayout pit;
    std::vector<double> garageDistances;
    bool ready = false;
};

TrackModel model;

enum PitPhase
{
    PIT_NONE,
    PIT_APPROACH,
    PIT_LANE,
    PIT_BOXING,
    PIT_STOPPED,
    PIT_RELEASE,
    PIT_EXIT
};

struct Driver
{
    double pace = 1.0;
    double racePace = 1.0;
    double racecraft = 1.0;
    int bay = 0;
    SdAiTask task = AI_RACE;
    double lane = 0;
    double laneTarget = 0;
    double planClock = 0;
    double steer = 0;
    double wheelBrake[4] = {1, 1, 1, 1};
    double tractionLimit = 1;
    double reaction = 0;
    int defendSide = 0;
    double defendTimer = 0;
    double commit = 0;
    int commitSide = 0;
    double push = 0;
    double lapNoise = 1.0;
    bool blueFlag = false;
    bool yielding = false;
    double yieldSide = 1.0;
    bool pitPending = false;
    int defendMoves = 0;
    double commitClock = 0;
    double defendLane = 0;
    double lastCornerClock = 0;
    PitPhase pit = PIT_NONE;
    int pitCompound = -1;
    double pitTime = 0;
    double pitClock = 0;
    bool pitDone = false;
    bool serviced = false;
    bool autoRelease = true;
    bool driveThrough = false;
    bool noService = false;
    bool tightEntry = false;
    double turnLead = 0;
    bool tightExit = false;
    bool deferredPit = false;
    int deferredCompound = 0;
    double deferredTime = 0;
    double caution = 1.0;
    double speedCap = 1e9;
    double holdClock = 0;
    double stuckClock = 0;
    double crawlClock = 0;
    double stuckTotal = 0;
    double reverseClock = 0;
    double rejoinClock = 0;
    double slide = 0;
    double outLapGap = 0;
    double grip = 1.0;
    double wet = 1.0;
    double wetLine = 1.0;
    double wetOff = 1.0;
    bool rain = false;
    double turnStretch = 1.0;
    double aero = 1.0;
    double leak = 0.0;
    double gripClock = 0;
    double weight = 1.0;
    bool opening = false;
    double water = 0.0;
    int passing = -1;
    int passSide = 0;
    bool passOn = false;
    double passLateral = 0;
    double passGoal = 0;
    double box = -1;
    bool stacked = false;
    double brakeOff = 0;
    double match = 0;
    double deficit = 0;
    bool deficitKnown = false;
    double deficitAge = 0;
    double wakeAero = 1.0;
    double wakeFrom = 0.0;
    bool wakeActive = false;
    double wakeClock = 0.0;
    double wakePlanned = 1.0;
    double wakeRatio[wakeSamples] = {};
    int waits = -1;
    unsigned long long beside = 0;
    double haltClock = 0;
    double wedgeClock = 0;
};

enum HumanPhase
{
    HUMAN_TRACK,
    HUMAN_ENTERING,
    HUMAN_BOXING,
    HUMAN_QUEUED,
    HUMAN_SERVICE,
    HUMAN_RELEASE,
    HUMAN_LEAVING
};

struct HumanPit
{
    int phase = HUMAN_TRACK;
    double left = 1e9;
};

struct Forecast
{
    double s[planSteps + 1];
    double l[planSteps + 1];
    double v[planSteps + 1];
    double halfLat[planSteps + 1];
    double halfLong[planSteps + 1];
};

std::vector<Driver> drivers;
std::vector<Forecast> forecasts;
double forecastClock = -1;
std::vector<double> strickenUntil;
std::vector<char> stricken;
std::vector<HumanPit> humanPits;
double paceScale = 1.0;
double dryShare = 1.0;
bool wetLines = false;
double lineClock = -1.0;
std::vector<std::vector<double>> markTimes;
std::vector<int> lastMarks;

double wrap(double d)
{
    double m = fmod(d, model.length);
    return m < 0 ? m + model.length : m;
}

double delta(double from, double to)
{
    double d = wrap(to - from);
    return d > model.length / 2 ? d - model.length : d;
}

int sampleIndex(double s)
{
    int i = (int)(wrap(s) / sampleStep);
    return i >= model.count ? i - model.count : i;
}

template <class Value>
double sampled(const std::vector<Value> &values, double s)
{
    double x = wrap(s) / sampleStep;
    int i = (int)x;
    double t = x - i;
    int a = i % model.count;
    int b = (i + 1) % model.count;
    return values[a] + (values[b] - values[a]) * t;
}

void laneSlot(double d, int *low, int *high, double *t)
{
    if (d <= laneOffsets[0])
    {
        *low = *high = 0;
        *t = 0;
        return;
    }
    if (d >= laneOffsets[laneCount - 1])
    {
        *low = *high = laneCount - 1;
        *t = 0;
        return;
    }
    int i = 0;
    while (i < laneCount - 2 && d > laneOffsets[i + 1])
        i++;
    *low = i;
    *high = i + 1;
    *t = (d - laneOffsets[i]) / (laneOffsets[i + 1] - laneOffsets[i]);
}

double laneSpeedAt(double s, double d)
{
    int a, b;
    double t;
    laneSlot(d, &a, &b, &t);
    double va = sampled(model.laneSpeed[a], s);
    if (a == b)
        return va;
    return va + (sampled(model.laneSpeed[b], s) - va) * t;
}

double laneLateralAt(double s, double d)
{
    int a, b;
    double t;
    laneSlot(d, &a, &b, &t);
    double la = sampled(model.laneLateral[a], s);
    if (a == b)
        return la;
    return la + (sampled(model.laneLateral[b], s) - la) * t;
}

tTrkLocPos locate(double s, double l)
{
    tTrkLocPos onRoad;
    if (sdEntryRoadPlace(wrap(s), l, &onRoad))
        return onRoad;
    int index = sampleIndex(s);
    tTrackSeg *seg = model.segments[index];
    double d = wrap(s);
    for (int guard = 0; guard < 4 && d < seg->lgfromstart && seg->lgfromstart - d < model.length / 2; guard++)
        seg = seg->prev;
    for (int guard = 0; guard < 4 && d >= seg->lgfromstart + seg->length; guard++)
        seg = seg->next;
    tTrkLocPos pos;
    pos.seg = seg;
    pos.type = TR_LPOS_MAIN;
    double along = d - seg->lgfromstart;
    pos.toStart = (tdble)(seg->type == TR_STR ? along : along / seg->radius);
    pos.toMiddle = (tdble)l;
    pos.toRight = seg->width / 2 + pos.toMiddle;
    pos.toLeft = seg->width / 2 - pos.toMiddle;
    return pos;
}

void globalPoint(double s, double l, double *x, double *y)
{
    tTrkLocPos pos = locate(s, l);
    tdble gx, gy;
    RtTrackLocal2Global(&pos, &gx, &gy, TR_TOMIDDLE);
    *x = gx;
    *y = gy;
}

double curvatureOf(double ax, double ay, double bx, double by, double cx, double cy)
{
    double ux = bx - ax, uy = by - ay, vx = cx - bx, vy = cy - by;
    double cross = ux * vy - uy * vx;
    double lu = hypot(ux, uy), lv = hypot(vx, vy), lw = hypot(cx - ax, cy - ay);
    double denom = lu * lv * lw;
    return denom > 1e-6 ? 2.0 * cross / denom : 0.0;
}

double lateralLimit(double v, double aero = 1.0)
{
    return gripFloor + gripAero * aero * v * v;
}

double cornerGrip(double v, double boost, double aero = 1.0)
{
    return lateralLimit(v, aero) + boost * std::max(0.0, 1.0 - v / slowGripFade);
}

double remainingGrip(double v, double k, double limit, double boost, double aero = 1.0)
{
    double used = std::min(1.0, pow(k * v * v / cornerGrip(v, boost, aero), 2.0));
    return limit * sqrt(1.0 - used);
}

double brakeLimit(double v, double k, double boost = slowGrip, double aero = 1.0)
{
    return remainingGrip(v, k, brakeFloor + brakeAero * aero * v * v, boost, aero);
}

double cornerSpeed(double k, double boost, double aero = 1.0)
{
    double size = std::max(fabs(k), 1e-6);
    double v = topSpeed;
    for (int i = 0; i < 30; i++)
    {
        double next = std::min(topSpeed, sqrt(cornerGrip(v, boost, aero) / size));
        if (next == v)
            break;
        v = next;
    }
    return v;
}

void smooth(std::vector<double> &values, int width)
{
    int n = (int)values.size();
    std::vector<double> sum(n);
    double window = 0;
    for (int k = -width; k <= width; k++)
        window += values[((k % n) + n) % n];
    for (int i = 0; i < n; i++)
    {
        sum[i] = window / (2 * width + 1);
        window += values[(i + width + 1) % n] - values[((i - width) % n + n) % n];
    }
    values = sum;
}

void buildLaneSet(const std::vector<double> &raw, const std::vector<double> &gain, double boost, LaneSet &lanes)
{
    int n = model.count;
    lanes.line = raw;
    smooth(lanes.line, lineSmoothing);
    for (int i = 0; i < n; i++)
        lanes.line[i] = std::max(model.rightBound[i], std::min(model.leftBound[i], lanes.line[i]));
    for (int j = 0; j < laneCount; j++)
    {
        std::vector<double> lateral(n);
        std::vector<double> room(n);
        double sign = laneOffsets[j] >= 0 ? 1.0 : -1.0;
        for (int i = 0; i < n; i++)
        {
            double limit = sign > 0 ? model.leftBound[i] : model.rightBound[i];
            room[i] = std::max(0.0, std::min(fabs(laneOffsets[j]), (limit - lanes.line[i]) * sign));
        }
        std::vector<double> tight = room;
        for (int i = 0; i < n; i++)
            for (int k = -laneWindow; k <= laneWindow; k++)
                tight[i] = std::min(tight[i], room[((i + k) % n + n) % n]);
        smooth(tight, laneSmoothing);
        smooth(tight, laneSmoothing);
        for (int i = 0; i < n; i++)
            lateral[i] = lanes.line[i] + sign * tight[i];
        std::vector<double> px(n), py(n), k(n);
        for (int i = 0; i < n; i++)
            globalPoint(i * sampleStep, lateral[i], &px[i], &py[i]);
        for (int i = 0; i < n; i++)
        {
            int a = (i - 3 + n) % n, b = (i + 3) % n;
            k[i] = curvatureOf(px[a], py[a], px[i], py[i], px[b], py[b]);
        }
        smooth(k, 1);
        if (j == laneCentre)
            lanes.kappa = k;
        std::vector<double> limit(n);
        for (int i = 0; i < n; i++)
            limit[i] = cornerSpeed(k[i], boost) * gain[i];
        int start = (int)(std::min_element(limit.begin(), limit.end()) - limit.begin());
        std::vector<double> speed = limit;
        for (int pass = 0; pass < speedPasses; pass++)
            for (int m = n - 1; m >= 0; m--)
            {
                int i = (start + m) % n;
                int next = (i + 1) % n;
                double v = speed[next];
                double reach = sqrt(v * v + 2.0 * sampleStep * brakeLimit(v, k[next], boost));
                speed[i] = std::min(limit[i], reach);
            }
        lanes.lateral[j].assign(lateral.begin(), lateral.end());
        lanes.speed[j].assign(speed.begin(), speed.end());
    }
}

void markBends()
{
    int n = model.count;
    model.bend.assign(n, 0.0);
    for (int i = 0; i < n; i++)
    {
        double tightest = 0.0;
        for (int k = -bendWindow; k <= bendWindow; k++)
            tightest = std::max(tightest, fabs(model.kappa[((i + k) % n + n) % n]));
        double share = (tightest - 1.0 / straightRadius) / (1.0 / bendRadius - 1.0 / straightRadius);
        model.bend[i] = std::max(0.0, std::min(1.0, share));
    }
    smooth(model.bend, bendSmoothing);
}

void applyBlend(double w)
{
    model.blend = w;
    const LaneSet &a = model.opening;
    const LaneSet &b = model.race;
    bool mixed = w > 0.0 && w < 1.0;
    model.line.resize(model.count);
    model.kappa.resize(model.count);
    for (int i = 0; i < model.count; i++)
    {
        model.line[i] = a.line[i] + (b.line[i] - a.line[i]) * w;
        model.kappa[i] = a.kappa[i] + (b.kappa[i] - a.kappa[i]) * w;
    }
    markBends();
    for (int j = 0; j < laneCount; j++)
    {
        model.laneLateral[j].resize(model.count);
        model.laneSpeed[j].resize(model.count);
        for (int i = 0; i < model.count; i++)
        {
            model.laneLateral[j][i] = a.lateral[j][i] + (b.lateral[j][i] - a.lateral[j][i]) * (float)w;
            model.laneSpeed[j][i] = mixed ? std::min(a.speed[j][i], b.speed[j][i]) : w > 0.0 ? b.speed[j][i] : a.speed[j][i];
        }
    }
}

void buildLanes()
{
    buildLaneSet(model.rawLine, model.gain, slowGrip, model.race);
    if (model.openingRaw.empty())
        buildLaneSet(model.rawLine, model.gain, slowGrip, model.opening);
    else
        buildLaneSet(model.openingRaw, model.openingGain, 0.0, model.opening);
    applyBlend(model.blend);
}

void followLineFor(double sinceSignal, double now)
{
    double water = sdWeatherWaterAt(0.0, sampled(model.line, 0.0));
    wetLines = water > (wetLines ? wetLineOff : wetTrack);
    if (lineClock >= 0.0 && now > lineClock)
    {
        double step = (now - lineClock) / lineBlendTime;
        dryShare += std::max(-step, std::min(step, (wetLines ? 0.0 : 1.0) - dryShare));
    }
    lineClock = now;
    double w = dryShare * std::max(0.0, std::min(1.0, (sinceSignal - openingLapTime) / lineBlendTime));
    w = floor(w / lineBlendStep + 0.5) * lineBlendStep;
    if (model.ready && fabs(w - model.blend) > 1e-9)
        applyBlend(w);
}

struct Frame
{
    double ox, oy, oz, heading, sx, sy;
};

void toWorld(const Frame &frame, double x, double z, double *wx, double *wy)
{
    double ax = x - frame.ox;
    double ay = -z + frame.oz;
    double c = cos(-frame.heading), n = sin(-frame.heading);
    *wx = frame.sx + c * ax - n * ay;
    *wy = frame.sy + n * ax + c * ay;
}

struct Projected
{
    double s, l;
};

Projected project(tTrackSeg **hint, double wx, double wy)
{
    tTrkLocPos pos;
    RtTrackGlobal2Local(*hint, (tdble)wx, (tdble)wy, &pos, TR_LPOS_MAIN);
    *hint = pos.seg;
    double along = pos.seg->type == TR_STR ? pos.toStart : pos.toStart * pos.seg->radius;
    return {pos.seg->lgfromstart + along + sdEntryRoadStretch(pos), pos.toMiddle};
}

tTrackSeg *nearestSegment(double wx, double wy)
{
    tTrackSeg *best = model.segments[0];
    double closest = 1e18;
    for (tTrackSeg *seg : model.segments)
    {
        double cx = (seg->vertex[TR_SL].x + seg->vertex[TR_SR].x + seg->vertex[TR_EL].x + seg->vertex[TR_ER].x) / 4.0;
        double cy = (seg->vertex[TR_SL].y + seg->vertex[TR_SR].y + seg->vertex[TR_EL].y + seg->vertex[TR_ER].y) / 4.0;
        double d = (cx - wx) * (cx - wx) + (cy - wy) * (cy - wy);
        if (d < closest)
        {
            closest = d;
            best = seg;
        }
    }
    return best;
}

std::map<std::string, std::vector<double>> readData(const char *path)
{
    std::map<std::string, std::vector<double>> result;
    FILE *file = fopen(path, "r");
    if (!file)
        return result;
    char name[64];
    int count;
    while (fscanf(file, "%63s %d", name, &count) == 2)
    {
        std::vector<double> values(count);
        for (int i = 0; i < count; i++)
            if (fscanf(file, "%lf", &values[i]) != 1)
                break;
        result[name] = values;
    }
    fclose(file);
    return result;
}

void resample(const std::vector<Projected> &points, std::vector<double> &out, int count)
{
    std::vector<double> sum(count, 0.0), weight(count, 0.0);
    for (const Projected &p : points)
    {
        int i = sampleIndex(p.s);
        sum[i] += p.l;
        weight[i] += 1.0;
    }
    out.assign(count, 0.0);
    int first = -1;
    for (int i = 0; i < count; i++)
        if (weight[i] > 0)
        {
            first = i;
            break;
        }
    if (first < 0)
        return;
    double previous = sum[first] / weight[first];
    int previousIndex = first;
    for (int m = 1; m <= count; m++)
    {
        int i = (first + m) % count;
        if (weight[i] <= 0)
            continue;
        double value = sum[i] / weight[i];
        int gap = (i - previousIndex + count) % count;
        if (gap == 0)
            gap = count;
        for (int g = 0; g < gap; g++)
        {
            int k = (previousIndex + g) % count;
            out[k] = previous + (value - previous) * g / gap;
        }
        previous = value;
        previousIndex = i;
    }
}

double pitShift(double s)
{
    const PitLayout &p = model.pit;
    double fromStart = wrap(s - p.wallStart);
    double span = wrap(p.shiftEnd - p.wallStart);
    if (fromStart <= span)
        return p.shift;
    double before = wrap(p.wallStart - s);
    double after = wrap(s - p.shiftEnd);
    double t = std::max({1.0 - before / p.ramp, 1.0 - after / p.ramp, 0.0});
    return p.shift * t * t * (3.0 - 2.0 * t);
}

bool onArc(double s, double from, double to)
{
    return wrap(s - from) <= wrap(to - from);
}


double ramp(double from, double full, double value)
{
    return std::max(0.0, std::min(1.0, (from - value) / (from - full)));
}

double ease(double t)
{
    double c = std::max(0.0, std::min(1.0, t));
    return c * c * (3.0 - 2.0 * c);
}

double pitSolid(double s)
{
    const PitLayout &p = model.pit;
    if (!onArc(s, p.deckStart, p.deckEnd))
        return p.pitWall + pitWallThin;
    double inside = std::min(wrap(s - p.deckStart), wrap(p.deckEnd - s));
    return p.pitWall + pitWallThin + (p.deck - pitWallThin) * ease(inside / p.deckRamp);
}

double garageDistance(int halfBay)
{
    if (halfBay >= 0 && halfBay < (int)model.garageDistances.size())
        return wrap(model.garageDistances[halfBay]);
    return wrap(model.pit.garageStart + halfBay * 0.5 * model.pit.spacing);
}

double boxDistance(int bay)
{
    return garageDistance(2 * bay + 1);
}

double stopBox(const Driver &driver)
{
    return driver.box >= 0 ? driver.box : boxDistance(driver.bay);
}

double boxLateralAt(double box)
{
    return model.pit.side * model.pit.boxLateral - pitShift(box);
}

double pitGripOf(double water, double tyres, bool rain)
{
    return rain ? std::max(pitGripFloor, std::min(1.0, water) * std::min(1.0, tyres / soundGrip)) : 1.0;
}

double pitWater(double at)
{
    return sdWeatherWaterAt(at, model.ready ? sampled(model.line, at) + besideLine : 0.0);
}

double wheelGrip(int index)
{
    double water = std::max(pitGripFloor, sdTyresWetShare(index));
    return pitGripOf(water, sdTyresWeakestAxle(index) * sdCarDamageGrip(index) / std::min(1.0, water), pitWater(ReInfo->s->cars[index]->_distFromStartLine) > 0.0);
}

double pitGrip(const Driver &driver)
{
    return pitGripOf(driver.wetOff, driver.grip / driver.wet, driver.rain);
}

void readGrip(int index, Driver &driver, tCarElt *car)
{
    double at = car->_distFromStartLine;
    double line = sampled(model.line, at);
    driver.grip = sdTyresWeakestAxle(index) * sdCarDamageGrip(index);
    driver.aero = std::max(0.2, std::min(1.0, sdCarAeroShare(index)));
    driver.leak = sdTyresWorstLeak(index);
    driver.wet = std::max(0.3, std::min(1.0, sdTyresWetShare(index)));
    driver.wetLine = std::max(0.3, std::min(1.0, sdTyresWetShareAt(index, sdWeatherWaterAt(at, line))));
    double water = pitWater(at);
    driver.wetOff = std::max(0.3, std::min(1.0, sdTyresWetShareAt(index, water)));
    driver.rain = water > 0.0;
    driver.water = sdWeatherWaterAt(at, line);
}

double stretchOf(double grip)
{
    return 1.0 / sqrt(grip);
}

double releaseLength(const Driver &driver)
{
    return driver.tightExit ? tightRelease * driver.turnStretch : releaseStraight + releaseRun * driver.turnStretch;
}

double boxingPath(const Driver &driver, double at)
{
    double box = stopBox(driver);
    double remaining = delta(at, box - (driver.stacked ? stackGap : 0.0));
    double straight = driver.tightEntry ? tightStraight : boxStraight;
    double blend = remaining < 0 ? 1.0 : ease(1.0 - (remaining - straight) / (driver.turnLead - straight));
    double laneAt = sampled(model.pitLateral, at);
    return laneAt + (boxLateralAt(box) - laneAt) * blend;
}

double releasePath(const Driver &driver, double at)
{
    double box = stopBox(driver);
    double run = delta(box, at);
    double blend = run < 0 ? 0.0 : driver.tightExit ? ease(run / (tightRelease * driver.turnStretch)) : ease((run - releaseStraight) / (releaseRun * driver.turnStretch));
    double laneAt = sampled(model.pitLateral, at);
    return boxLateralAt(box) + (laneAt - boxLateralAt(box)) * blend;
}

double approachPath(double at)
{
    const PitLayout &p = model.pit;
    if (onArc(at, p.entry + p.rampAfter, p.wallEnd))
        return sampled(model.pitLateral, at);
    if (!onArc(at, p.entry - p.rampBefore, p.entry + p.rampAfter))
        return sampled(model.line, at);
    double t = ease(1.0 - wrap(p.entry + p.rampAfter - at) / (p.rampAfter + p.rampBefore));
    double laneAt = sampled(model.pitLateral, std::max(wrap(at), p.entry + p.laneAfter));
    return sampled(model.line, at) + (laneAt - sampled(model.line, at)) * t;
}

double toLimiter(double from, double further = 0.0)
{
    const PitLayout &p = model.pit;
    if (!sdEntryRoadSpans(p.entry))
        return wrap(p.limitStart - limiterLead - from - further);
    from += further;
    double ahead = wrap(p.limitStart - from);
    if (ahead > model.length / 2)
        return 0.0;
    return ahead - sdEntryRoadExtra(from, ahead) - roadLimiterLead;
}

double realRun(double from, double ahead)
{
    return ahead - sdEntryRoadExtra(from, ahead);
}

double clampLateral(double s, double l)
{
    return std::max(sampled(model.rightBound, s), std::min(sampled(model.leftBound, s), l));
}

double gripScale(const Driver &driver)
{
    return sqrt(std::max(0.4, driver.grip / driver.wet) * driver.weight);
}

double wetScale(const Driver &driver, double v, double d)
{
    double g = driver.wetOff + (driver.wetLine - driver.wetOff) * sdWeatherLineShare(d);
    if (g >= 1.0)
        return 1.0;
    double aero = gripAero * v * v;
    return sqrt(g * gripFloor / (gripFloor + (1.0 - g) * aero));
}

bool limping(const Driver &driver)
{
    return driver.leak > limpLeak;
}

double damageScale(const Driver &driver, double lane, double s)
{
    bool limp = limping(driver);
    if (driver.aero >= 1.0 && !limp)
        return 1.0;
    double grip = limp ? limpGrip : 1.0;
    double room = fabs(sampled(model.kappa, s)) - gripAero * driver.aero * grip;
    double corner = room > 0.0 ? sqrt(gripFloor * grip / room) : 1e9;
    double cap = limp ? limpTopSpeed : 1e9;
    return std::min(1.0, std::min(corner, cap) / std::max(1.0, lane));
}

bool wet(const Driver &driver)
{
    return driver.water > wetTrack;
}

bool cautious(const Driver &driver)
{
    return driver.opening || wet(driver);
}

double driverScale(const Driver &driver)
{
    if (driver.task == AI_RACE)
    {
        double low = cautious(driver) ? openingManage : raceManage;
        double high = cautious(driver) ? openingPush : racePush;
        double manage = low + (high - low) * std::min(1.0, driver.push) + overdrive * std::max(0.0, driver.push - 1.0);
        return driver.racePace * manage * paceScale * gripScale(driver) * driver.lapNoise;
    }
    return driver.pace * paceScale * gripScale(driver) * driver.lapNoise;
}

double taskSpeedFactor(const Driver &driver, double s)
{
    if (driver.task == AI_OUT_LAP)
        return wrap(s) > model.length - outLapFinalRun ? 1.0 : outLapSpeed;
    if (driver.task == AI_IN_LAP || driver.task == AI_COOL_DOWN)
        return 0.8;
    return 1.0;
}

double wakeScale(const Driver &driver, double s)
{
    if (!driver.wakeActive)
        return 1.0;
    double along = wrap(s - driver.wakeFrom) / wakeStep;
    if (along >= wakeSamples - 1)
        return 1.0;
    int i = (int)along;
    double t = along - i;
    return driver.wakeRatio[i] + (driver.wakeRatio[i + 1] - driver.wakeRatio[i]) * t;
}

double cornerSpeedAt(double k, double aero)
{
    double room = std::max(fabs(k), 1e-6) - gripAero * aero;
    if (room <= 0.0)
        return topSpeed;
    double fast = sqrt(gripFloor / room);
    if (fast >= slowGripFade)
        return std::min(topSpeed, fast);
    double lean = slowGrip / slowGripFade;
    return std::min(topSpeed, (-lean + sqrt(lean * lean + 4.0 * room * (gripFloor + slowGrip))) / (2.0 * room));
}

void planWake(Driver &driver, double pos, double d)
{
    double aero = driver.wakeAero;
    double clean[wakeSamples];
    double dirty[wakeSamples];
    double k[wakeSamples];
    for (int i = 0; i < wakeSamples; i++)
    {
        double s = pos + i * wakeStep;
        k[i] = sampled(model.kappa, s);
        clean[i] = laneSpeedAt(s, d);
        dirty[i] = clean[i] * cornerSpeedAt(k[i], aero) / cornerSpeedAt(k[i], 1.0);
    }
    for (int i = wakeSamples - 2; i >= 0; i--)
    {
        double vc = clean[i + 1];
        double vd = dirty[i + 1];
        clean[i] = std::min(clean[i], sqrt(vc * vc + 2.0 * wakeStep * brakeLimit(vc, k[i + 1])));
        dirty[i] = std::min(dirty[i], sqrt(vd * vd + 2.0 * wakeStep * brakeLimit(vd, k[i + 1], slowGrip, aero)));
    }
    driver.wakeFrom = pos;
    for (int i = 0; i < wakeSamples; i++)
        driver.wakeRatio[i] = clean[i] > 0.1 ? std::min(1.0, dirty[i] / clean[i]) : 1.0;
}

void updateWake(int index, Driver &driver, tCarElt *car, double dt)
{
    driver.wakeAero += (sdWakeDownforce(index) - driver.wakeAero) * std::min(1.0, dt / wakeEase);
    bool wanted = !driver.opening && driver.wakeAero < wakeIgnore;
    driver.wakeClock -= dt;
    if (wanted && (!driver.wakeActive || driver.wakeClock <= 0.0 || fabs(driver.wakeAero - driver.wakePlanned) > wakeReplan))
    {
        planWake(driver, car->_distFromStartLine, driver.lane);
        driver.wakePlanned = driver.wakeAero;
        driver.wakeClock = wakeEvery;
    }
    driver.wakeActive = wanted;
}

double targetSpeedAt(const Driver &driver, double s, double d)
{
    double lane = laneSpeedAt(s, d);
    return lane * wetScale(driver, lane, d) * damageScale(driver, lane, s) * wakeScale(driver, s) * driverScale(driver) * taskSpeedFactor(driver, s);
}

bool human(int i)
{
    return sdCarHuman(i);
}

HumanPit &pitOf(int i)
{
    if ((int)humanPits.size() <= i)
        humanPits.resize(i + 1);
    return humanPits[i];
}

bool strickenCar(int i)
{
    return i < (int)stricken.size() && stricken[i];
}

bool activeCar(tSituation *s, int i)
{
    return (s->cars[i]->_state & RM_CAR_STATE_NO_SIMU) == 0;
}

bool ghostCar(int i)
{
    return drivers[i].task == AI_PARKED || drivers[i].task == AI_GARAGE;
}

void bodyExtent(double angle, double length, double width, double *halfLat, double *halfLong)
{
    double c = fabs(cos(angle)), n = fabs(sin(angle));
    *halfLat = 0.5 * (length * n + width * c);
    *halfLong = 0.5 * (length * c + width * n);
}

double relativeYaw(tCarElt *car)
{
    double angle = car->_yaw - RtTrackSideTgAngleL(&car->_trkPos);
    NORM_PI_PI(angle);
    return angle;
}

double trackBeyond(tCarElt *car);

double limiterCap(double limit, double grip, double run)
{
    return sqrt(limit * limit + 2.0 * pitBraking * grip * std::max(0.0, run));
}

double pitSpeedCap(const Driver &driver, double s)
{
    if (driver.pit == PIT_NONE)
        return 1e9;
    const PitLayout &p = model.pit;
    double limit = p.speedLimit / 3.6;
    if (driver.pit == PIT_STOPPED)
        return 0;
    if (driver.pit == PIT_APPROACH)
        return limiterCap(limit, 1.0, toLimiter(s));
    if (driver.pit == PIT_EXIT && !onArc(s, p.entry, p.wallEnd))
        return 60.0;
    return limit;
}

void updateStricken(tSituation *s);

void noteDeficit(Driver &driver, double deficit)
{
    if (driver.deficitKnown && fabs(deficit - driver.deficit) < gapJump)
        driver.match = std::max(0.0, std::min(1.0, driver.match + matchGain * (deficit - driver.deficit)));
    driver.deficit = deficit;
    driver.deficitKnown = true;
    driver.deficitAge = 0;
}

void updateMarks(tSituation *s)
{
    int count = std::max(1, (int)(model.length / markStep));
    if ((int)markTimes.size() != s->_ncars || (int)markTimes[0].size() != count)
    {
        markTimes.assign(s->_ncars, std::vector<double>(count, -1e9));
        lastMarks.assign(s->_ncars, -1);
    }
    double now = s->currentTime;
    for (int c = 0; c < s->_ncars; c++)
    {
        int mark = std::min(count - 1, (int)(wrap(s->cars[c]->_distFromStartLine) / markStep));
        if (mark == lastMarks[c])
            continue;
        lastMarks[c] = mark;
        markTimes[c][mark] = now;
        for (int h = 0; h < s->_ncars; h++)
        {
            if (!human(h) || !activeCar(s, h))
                continue;
            if (c != h && now - markTimes[h][mark] < gapWindow)
                noteDeficit(drivers[c], now - markTimes[h][mark]);
            for (int i = 0; c == h && i < s->_ncars; i++)
                if (i != h && now - markTimes[i][mark] < gapWindow)
                    noteDeficit(drivers[i], markTimes[i][mark] - now);
        }
    }
}

bool turningIn(int i, tCarElt *car)
{
    if (!human(i))
        return false;
    double toBox = wrap(stopBox(drivers[i]) - car->_distFromStartLine);
    return pitOf(i).phase == HUMAN_BOXING || (pitOf(i).phase == HUMAN_ENTERING && toBox < turnWarning);
}

void coverTurn(Forecast &f, double box)
{
    for (int k = 0; k <= planSteps; k++)
    {
        double low = std::min(f.l[k] - f.halfLat[k], box - f.halfLat[0]);
        double high = std::max(f.l[k] + f.halfLat[k], box + f.halfLat[0]);
        f.l[k] = 0.5 * (low + high);
        f.halfLat[k] = 0.5 * (high - low);
    }
}

void updateForecasts(tSituation *s)
{
    if (forecastClock == s->currentTime)
        return;
    forecastClock = s->currentTime;
    updateStricken(s);
    updateMarks(s);
    for (int i = 0; i < s->_ncars; i++)
    {
        tCarElt *car = s->cars[i];
        Forecast &f = forecasts[i];
        const Driver &driver = drivers[i];
        double pos = car->_distFromStartLine;
        double v = std::max(0.0, (double)car->_speed_x);
        double lateral = car->_trkPos.toMiddle;
        double lineHere = sampled(model.line, pos);
        double d = lateral - lineHere;
        double angle = relativeYaw(car);
        bool lost = trackBeyond(car) > 1.5 && driver.pit == PIT_NONE;
        bool ai = !human(i) && !strickenCar(i) && !lost && fabs(angle) < 1.0;
        bool still = (human(i) || strickenCar(i)) && v < stillSpeed && car->_accel_x < stillAccel;
        double vl = v * sin(angle);
        double decelNow = std::min(0.0, (double)car->_accel_x);
        double startSpeed = v;
        double lengthCar = car->_dimension_x;
        double widthCar = car->_dimension_y;
        f.s[0] = pos;
        f.l[0] = lateral;
        f.v[0] = v;
        bodyExtent(angle, lengthCar, widthCar, &f.halfLat[0], &f.halfLong[0]);
        for (int k = 1; k <= planSteps; k++)
        {
            double limit = ai ? targetSpeedAt(driver, f.s[k - 1], d) : lost ? offTrackSpeed : laneSpeedAt(f.s[k - 1], d) * gripScale(driver) * wetScale(driver, laneSpeedAt(f.s[k - 1], d), d);
            limit = std::min(limit, pitSpeedCap(driver, f.s[k - 1]));
            if (ai && (driver.task == AI_PARKED || driver.task == AI_GARAGE))
                limit = 0;
            double t = k * planStep;
            double next = std::min(limit, v + forecastAccel * planStep);
            next = std::max(next, v - 40.0 * planStep);
            next = std::min(next, std::max(0.0, startSpeed + decelNow * std::min(t, 0.5)) + forecastAccel * std::max(0.0, t - 0.5));
            if (still)
                next = std::max(0.0, startSpeed + decelNow * t);
            v = std::max(0.0, next);
            f.s[k] = f.s[k - 1] + v * planStep * sdEntryRoadScale(f.s[k - 1], f.l[k - 1]);
            if (ai && driver.pit != PIT_NONE)
            {
                if (driver.pit == PIT_APPROACH)
                    f.l[k] = approachPath(f.s[k]);
                else if (driver.pit == PIT_BOXING)
                    f.l[k] = boxingPath(driver, f.s[k]);
                else if (driver.pit == PIT_RELEASE)
                    f.l[k] = releasePath(driver, f.s[k]);
                else
                    f.l[k] = driver.pit == PIT_EXIT ? sampled(model.pitLateral, f.s[k]) : lateral;
            }
            else if (ai)
            {
                double dPlanned = driver.lane + (driver.laneTarget - driver.lane) * std::min(1.0, t / 1.2);
                f.l[k] = laneLateralAt(f.s[k], dPlanned);
                if (driver.passOn)
                {
                    double goal = driver.passing >= 0 ? driver.passGoal : f.l[k];
                    f.l[k] = lateral + std::max(-passRate * t, std::min(passRate * t, goal - lateral));
                }
            }
            else
            {
                double fade = exp(-t / 1.1);
                double next = f.l[k - 1] + vl * fade * planStep;
                if (human(i))
                    f.l[k] = std::max(std::min(sampled(model.rightBound, f.s[k]), lateral), std::min(std::max(sampled(model.leftBound, f.s[k]), lateral), next));
                else
                    f.l[k] = clampLateral(f.s[k], next);
            }
            f.v[k] = v;
            double run = std::max(0.5, f.s[k] - f.s[k - 1]);
            double pathAngle = atan2(f.l[k] - f.l[k - 1], run);
            double slipFade = exp(-t / 0.7);
            bodyExtent(pathAngle + (angle - pathAngle) * slipFade, lengthCar, widthCar, &f.halfLat[k], &f.halfLong[k]);
        }
        if (turningIn(i, car))
            coverTurn(f, boxLateralAt(stopBox(driver)));
    }
}

struct Rival
{
    int index;
    double gap;
    bool attacker;
    bool level;
    bool racer;
};

int nextCornerSide(double s, double look)
{
    double total = 0;
    for (double d = 0; d < look; d += 8.0)
    {
        double k = sampled(model.kappa, s + d);
        if (fabs(k) > 1.0 / 180.0)
            total += k;
        else if (total != 0.0 && d > 30.0)
            break;
    }
    if (total > 0)
        return 1;
    return total < 0 ? -1 : 0;
}

double trackBeyond(tCarElt *car)
{
    double pos = car->_distFromStartLine;
    double lateral = car->_trkPos.toMiddle;
    return std::max(lateral - sampled(model.leftBound, pos), sampled(model.rightBound, pos) - lateral);
}

double alongScale(double s, double l)
{
    double road = sdEntryRoadScale(s, l);
    if (road != 1.0)
        return 1.0 / road;
    return std::max(0.45, 1.0 - sampled(model.centreKappa, s) * l);
}

double slowMargin(double v)
{
    return v < slowCornerSpeed && v > slowCornerFloor ? slowCornerClearance : 0.0;
}

double candidateCost(const Driver &driver, tCarElt *car, const std::vector<Rival> &rivals, double candidate, tSituation *s)
{
    double lengthCar = car->_dimension_x;
    double widthCar = car->_dimension_y;
    double pos = car->_distFromStartLine;
    double v = std::max(1.0, (double)car->_speed_x);
    double d = driver.lane;
    double start = pos;
    double kBefore = sampled(model.kappa, pos);
    double rate = laneChangeRate * (1.0 - std::min(0.75, fabs(kBefore) * v * v / lateralLimit(v)));
    double penalty = 0;
    double previousLateral = laneLateralAt(pos, d);
    for (int k = 1; k <= planSteps; k++)
    {
        double step = rate * planStep;
        d += std::max(-step, std::min(step, candidate - d));
        double limit = targetSpeedAt(driver, pos, d);
        double next = std::min(limit, v + accelModel * planStep);
        next = std::max(next, v - 42.0 * planStep);
        double lateral = laneLateralAt(pos, d);
        double run = std::max(0.5, v * planStep);
        double halfLat, halfLong;
        bodyExtent(atan2(lateral - previousLateral, run), lengthCar, widthCar, &halfLat, &halfLong);
        previousLateral = lateral;
        double early = 1.0 + 3.0 * (1.0 - (double)k / planSteps);
        for (const Rival &rival : rivals)
        {
            if (rival.attacker)
                continue;
            const Forecast &f = forecasts[rival.index];
            double gap = rival.gap + (f.s[k] - f.s[0]) - (pos - start);
            double lateralGap = fabs(f.l[k] - lateral);
            double side = halfLat + f.halfLat[k] + (rival.level ? racerClearance : lateralClearance + slowMargin(next));
            double reach = (halfLong + f.halfLong[k] + longClearance) / alongScale(pos, lateral);
            if (lateralGap >= side)
                continue;
            if (fabs(gap) < reach)
            {
                penalty += 400.0 * early * (side - lateralGap) / side;
            }
            else if (gap > 0)
            {
                double follow = reach + next * 0.04;
                if (gap < follow + std::max(0.0, next - f.v[k]) * 0.35)
                    next = std::max(0.0, std::min(next, f.v[k] + std::max(0.0, gap - follow) * 0.6));
            }
        }
        v = next;
        double progress = v / std::max(0.5, 1.0 - sampled(model.centreKappa, pos) * lateral);
        pos += progress * planStep;
    }
    double travelled = pos - start;
    double lineCost = offLineCost;
    for (const Rival &rival : rivals)
        if (rival.racer && fabs(rival.gap) < std::max(1.0, (double)car->_speed_x) * fightGapAhead)
            lineCost = fightLineCost;
    double offLine = fabs(candidate) * lineCost * (driver.task == AI_PUSH_LAP ? pushLapLineWeight : 1.0);
    double firstLap = sdRaceControlSinceSignal(s) < 12.0 ? 3.0 : 1.0;
    double change = fabs(candidate - driver.laneTarget) * laneChangeCost * firstLap;
    return -travelled + offLine + change + penalty;
}

double axleAhead(tCarElt *car)
{
    return 0.5 * (car->priv.wheel[FRNT_RGT].relPos.x + car->priv.wheel[FRNT_LFT].relPos.x);
}

bool earnedRoom(tSituation *s, int car, int from)
{
    return delta(s->cars[from]->_distFromStartLine, s->cars[car]->_distFromStartLine) + axleAhead(s->cars[car]) >= mirrorReach;
}

double offTrackBy(tCarElt *car)
{
    double pos = car->_distFromStartLine;
    double lateral = car->_trkPos.toMiddle;
    return std::max(lateral - sampled(model.leftLimit, pos), sampled(model.rightLimit, pos) - lateral);
}

bool racingHuman(tSituation *s, int index, int i)
{
    tCarElt *car = s->cars[i];
    return human(i) && !drivers[index].opening && !strickenCar(i) && car->_speed_x > racerSpeed && fabs(relativeYaw(car)) < racerYaw && offTrackBy(car) < racerBeyond;
}

bool owesPlace(int i, int index)
{
    return sdStewardsGiveBackTo(i) == index;
}

bool roomFor(tSituation *s, int index, int i)
{
    return earnedRoom(s, index, i) || owesPlace(i, index);
}

bool attackerBehind(tSituation *s, int index, int i, double gap)
{
    return racingHuman(s, index, i) && gap < 0 && !earnedRoom(s, i, index);
}

bool attackedUnderBraking(int index, tCarElt *car, tSituation *s)
{
    if (car->_brakeCmd < brakingMoveCmd)
        return false;
    for (int i = 0; i < s->_ncars; i++)
    {
        if (!racingHuman(s, index, i) || !activeCar(s, i))
            continue;
        double gap = delta(car->_distFromStartLine, s->cars[i]->_distFromStartLine);
        if (gap < 0 && gap > -brakingMoveReach)
            return true;
    }
    return false;
}

double holdLineUnderBraking(int index, Driver &driver, tCarElt *car, tSituation *s, double lateral)
{
    double line = sampled(model.line, car->_distFromStartLine);
    double off = car->_trkPos.toMiddle - line;
    if (!attackedUnderBraking(index, car, s))
    {
        driver.brakeOff = off;
        return lateral;
    }
    const auto towardLine = [&](double x) { return std::max(std::min(0.0, driver.brakeOff), std::min(std::max(0.0, driver.brakeOff), x)); };
    driver.brakeOff = towardLine(off);
    return line + towardLine(lateral - line);
}

void gatherRivals(tCarElt *car, tSituation *s, int index, std::vector<Rival> &rivals)
{
    rivals.clear();
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i))
            continue;
        if (drivers[i].pit != PIT_NONE && drivers[i].pit != PIT_APPROACH && drivers[i].pit != PIT_EXIT)
            continue;
        double gap = delta(car->_distFromStartLine, s->cars[i]->_distFromStartLine);
        if (gap > -rivalWindowBehind && gap < rivalWindowAhead)
            rivals.push_back({i, gap, attackerBehind(s, index, i, gap), racingHuman(s, index, i) && roomFor(s, index, i), racingHuman(s, index, i)});
    }
}

double yieldSideAt(double pos)
{
    double left = 1e9, right = 1e9;
    for (double d = 0; d < yieldLook; d += 8.0)
    {
        double line = sampled(model.line, pos + d);
        left = std::min(left, sampled(model.leftBound, pos + d) - line);
        right = std::min(right, line - sampled(model.rightBound, pos + d));
    }
    return left > right ? 1.0 : -1.0;
}

double fightBonus(int index, const Driver &driver, tCarElt *car, tSituation *s, const std::vector<Rival> &rivals, double candidate)
{
    if (driver.task != AI_RACE || sdRaceControlRacingHeld())
        return 0;
    double pos = car->_distFromStartLine;
    double v = std::max(5.0, (double)car->_speed_x);
    int side = nextCornerSide(pos, 320.0);
    if (side == 0)
        return 0;
    double candidateLateral = laneLateralAt(pos + v * 1.5, candidate);
    double lineLateral = sampled(model.line, pos + v * 1.5);
    double towardsInside = (candidateLateral - lineLateral) * side;
    double bonus = 0;
    for (const Rival &rival : rivals)
    {
        const Forecast &f = forecasts[rival.index];
        if (rival.gap > 0 && rival.gap / v < attackFrom)
        {
            double rivalInside = (f.l[6] - lineLateral) * side;
            double clearOfRival = towardsInside - rivalInside;
            double room = f.halfLat[6] * 2.0 + 0.4;
            double share = clearOfRival > room ? 1.0 : rival.racer && rivalInside > coverInside && clearOfRival < -room ? outsideShare : 0.0;
            bonus += share * attackBonus * driver.racecraft * ramp(attackFrom, attackFull, rival.gap / v);
        }
        else if (rival.gap < 0 && -rival.gap / v < fightGapBehind && !drivers[rival.index].blueFlag)
        {
            double reach = forecasts[index].halfLong[0] + f.halfLong[0] + 0.8;
            bool overlapped = -rival.gap < reach;
            bool brakingNow = sampled(model.kappa, pos + v * 0.8) != 0.0 && targetSpeedAt(driver, pos + v * 0.8, 0.0) < v - 5.0;
            bool holding = driver.defendMoves > 0 && fabs(candidate - driver.laneTarget) < 0.01;
            bool late = human(rival.index) && -rival.gap / v < lateDefend;
            bool moving = driver.defendMoves == 0 && !brakingNow && !late;
            if (!overlapped && (holding || moving) && towardsInside > 1.0 && towardsInside < 4.5)
                bonus += defendBonus * driver.racecraft;
        }
    }
    return bonus;
}

void plan(int index, Driver &driver, tCarElt *car, tSituation *s)
{
    static std::vector<Rival> rivals;
    gatherRivals(car, s, index, rivals);
    double pos = car->_distFromStartLine;
    if (fabs(sampled(model.kappa, pos)) > 1.0 / 150.0)
        driver.defendMoves = 0;
    if (rivals.empty())
    {
        driver.laneTarget = 0;
        return;
    }
    if (driver.blueFlag)
    {
        if (!driver.yielding)
        {
            driver.yielding = true;
            driver.yieldSide = yieldSideAt(pos);
        }
        driver.laneTarget = driver.yieldSide * yieldLane;
        return;
    }
    driver.yielding = false;
    double previous = driver.laneTarget;
    double best = 1e18;
    double choice = driver.laneTarget;
    double keep = 1e18;
    for (int j = 0; j < laneCount; j++)
    {
        double cost = candidateCost(driver, car, rivals, laneOffsets[j], s) - fightBonus(index, driver, car, s, rivals, laneOffsets[j]);
        if (fabs(laneOffsets[j] - previous) < 0.01)
            keep = cost;
        if (cost < best)
        {
            best = cost;
            choice = laneOffsets[j];
        }
    }
    driver.commitClock -= planPeriod;
    if (driver.commitClock > 0 && keep < best + keepLaneMargin)
        return;
    if (fabs(choice - previous) > 0.01)
        driver.commitClock = commitTime;
    driver.laneTarget = choice;
    if (fabs(choice - previous) > 1.0)
        for (const Rival &rival : rivals)
            if (rival.gap < 0 && rival.gap > -60.0)
                driver.defendMoves = 1;
}

bool slowCornerAhead(const Driver &driver, double pos, double v)
{
    return slowMargin(v) > 0.0 || targetSpeedAt(driver, pos + v * 2.0, driver.lane) < slowCornerSpeed;
}

void updateStricken(tSituation *s)
{
    strickenUntil.resize(s->_ncars, -1);
    stricken.resize(s->_ncars, 0);
    for (int i = 0; i < s->_ncars; i++)
    {
        tCarElt *car = s->cars[i];
        double speed = hypot(car->_speed_x, car->_speed_y);
        bool racing = human(i) ? !sdRaceControlRacingHeld() : drivers[i].pit == PIT_NONE && !ghostCar(i) && (!sdRaceControlRacingHeld() || sdRaceControlNeutralised());
        bool watched = racing && activeCar(s, i) && speed < strickenSpeed && !sdAiInPitLaneAt(car);
        bool halted = human(i) ? speed < crawlSpeed && sdRaceControlSinceSignal(s) > strickenGrace : drivers[i].haltClock > haltHold;
        if (watched && (halted || (human(i) && sdStewardsTrouble(i) > 0)))
            strickenUntil[i] = s->currentTime + strickenHold;
        stricken[i] = watched && s->currentTime < strickenUntil[i];
    }
}

struct Wreck
{
    int index;
    double gap;
    double reach;
    double low;
    double high;
    double moving;
    double right;
    double left;
};

struct Corridor
{
    double low;
    double high;
    bool carBelow;
    bool carAbove;
};

bool wreckAhead(int index, int h, tCarElt *car, tSituation *s, Wreck &wreck)
{
    const Forecast &me = forecasts[index];
    const Forecast &f = forecasts[h];
    double v = std::max(0.0, (double)car->_speed_x);
    wreck = {h, delta(car->_distFromStartLine, f.s[0]), me.halfLong[0] + f.halfLong[0], 1e9, -1e9, std::max(0.0, -(double)s->cars[h]->_speed_x), -1e9, 1e9};
    if (wreck.gap < -wreck.reach || wreck.gap > std::max(passLookMin, v * passLook))
        return false;
    for (int k = 0; k <= passSteps; k++)
    {
        wreck.low = std::min(wreck.low, f.l[k] - f.halfLat[k]);
        wreck.high = std::max(wreck.high, f.l[k] + f.halfLat[k]);
    }
    for (int j = -1; j <= 1; j++)
    {
        double at = f.s[0] + j * (f.halfLong[0] + 4.0);
        wreck.left = std::min(wreck.left, sampled(model.leftBound, at));
        wreck.right = std::max(wreck.right, sampled(model.rightBound, at));
    }
    double half = car->_dimension_y * 0.5;
    return wreck.low <= wreck.left + half && wreck.high >= wreck.right - half;
}

void gatherWrecks(int index, tCarElt *car, tSituation *s, std::vector<Wreck> &wrecks)
{
    wrecks.clear();
    Wreck wreck;
    for (int h = 0; h < (int)stricken.size(); h++)
        if (h != index && stricken[h] && wreckAhead(index, h, car, s, wreck))
            wrecks.push_back(wreck);
    std::sort(wrecks.begin(), wrecks.end(), [](const Wreck &a, const Wreck &b) { return a.gap < b.gap; });
    size_t count = 1;
    while (count < wrecks.size() && wrecks[count].gap - wrecks[count - 1].gap < passCluster)
        count++;
    wrecks.resize(std::min(count, wrecks.size()));
}

void findCorridors(const std::vector<Wreck> &wrecks, double half, double clearance, std::vector<Corridor> &corridors)
{
    corridors.assign(1, {-1e9, 1e9, false, false});
    for (const Wreck &wreck : wrecks)
        corridors[0] = {std::max(corridors[0].low, wreck.right), std::min(corridors[0].high, wreck.left), false, false};
    for (const Wreck &wreck : wrecks)
    {
        double need = half + clearance + passMoving * wreck.moving;
        std::vector<Corridor> split;
        for (const Corridor &c : corridors)
        {
            if (wreck.low - need >= c.low)
                split.push_back({c.low, std::min(c.high, wreck.low - need), c.carBelow, c.carAbove || wreck.low - need < c.high});
            if (wreck.high + need <= c.high)
                split.push_back({std::max(c.low, wreck.high + need), c.high, c.carBelow || wreck.high + need > c.low, c.carAbove});
        }
        corridors = split;
    }
}

double corridorShift(const Corridor &c, double from)
{
    return std::max(0.0, std::max(c.low - from, from - c.high));
}

const Corridor *chooseCorridor(const std::vector<Corridor> &corridors, const Driver &driver, const Wreck &nearest, double wanted)
{
    const Corridor *best = nullptr;
    double least = 1e18;
    double middle = 0.5 * (nearest.low + nearest.high);
    for (const Corridor &c : corridors)
    {
        int side = 0.5 * (c.low + c.high) > middle ? 1 : -1;
        double cost = corridorShift(c, wanted) + (driver.passSide != 0 && side != driver.passSide ? passLookMin : 0.0);
        if (cost < least || (cost == least && side > 0))
        {
            least = cost;
            best = &c;
        }
    }
    return best;
}

double passSpeed(const Wreck &wreck, double goal, double mine, double half, double clearance)
{
    bool left = goal > 0.5 * (wreck.low + wreck.high);
    double clear = (left ? goal - wreck.high : wreck.low - goal) - half;
    double run = std::max(0.0, wreck.gap - wreck.reach - 2.0);
    double shift = left ? wreck.high + half + passMargin - mine : mine - (wreck.low - half - passMargin);
    double steer = shift > 0.0 ? passFloor + run * passRate / shift : 1e9;
    double speed = clearance < passClearance ? passFloor : passBase + passGain * std::max(0.0, clear - passClearance);
    return std::min(steer, sqrt(speed * speed + 2.0 * passDecel * run));
}

bool planPass(const std::vector<Wreck> &wrecks, Driver &driver, tCarElt *car, double wanted, double *goal, double *cap)
{
    static std::vector<Corridor> corridors;
    double half = car->_dimension_y * 0.5;
    double clearance = passClearance;
    findCorridors(wrecks, half, clearance, corridors);
    if (corridors.empty())
    {
        clearance = passTight;
        findCorridors(wrecks, half, clearance, corridors);
    }
    const Corridor *c = chooseCorridor(corridors, driver, wrecks[0], wanted);
    if (!c)
        return false;
    driver.passSide = 0.5 * (c->low + c->high) > 0.5 * (wrecks[0].low + wrecks[0].high) ? 1 : -1;
    double spare = std::min(passSpare, (c->high - c->low) * (c->carBelow && c->carAbove ? 0.5 : 1.0));
    *goal = std::max(c->low + (c->carBelow ? spare : 0.0), std::min(c->high - (c->carAbove ? spare : 0.0), wanted));
    for (const Wreck &wreck : wrecks)
        *cap = std::min(*cap, passSpeed(wreck, *goal, car->_trkPos.toMiddle, half, clearance));
    return true;
}

double passStricken(int index, Driver &driver, tCarElt *car, tSituation *s, double wanted, double dt, double *cap)
{
    static std::vector<Wreck> wrecks;
    double goal = wanted;
    driver.passing = -1;
    gatherWrecks(index, car, s, wrecks);
    if (!wrecks.empty() && planPass(wrecks, driver, car, wanted, &goal, cap))
    {
        if (!driver.passOn)
            driver.passLateral = car->_trkPos.toMiddle;
        driver.passOn = true;
        driver.passing = wrecks[0].index;
    }
    else
        driver.passSide = 0;
    if (!driver.passOn)
        return wanted;
    double step = passRate * dt;
    driver.passGoal = goal;
    driver.passLateral += std::max(-step, std::min(step, goal - driver.passLateral));
    if (driver.passing < 0 && fabs(goal - driver.passLateral) < 0.05)
        driver.passOn = false;
    return driver.passLateral;
}

bool passingBy(int index, int i)
{
    return drivers[index].passing >= 0 && strickenCar(i);
}

bool besideMe(int index, int i, tCarElt *car, tCarElt *other, double gap, double bodies)
{
    double pos = car->_distFromStartLine;
    double bend = sampled(model.bend, pos);
    unsigned long long bit = 1ull << i;
    unsigned long long &beside = drivers[index].beside;
    bool bends = bend > bendLeast;
    double hold = bends && beside & bit ? bendHold : 0.0;
    bool near = fabs(gap) <= (bodies + besideAhead + hold) / alongScale(pos, car->_trkPos.toMiddle);
    if (near && bends)
    {
        double dx = other->_pos_X - car->_pos_X;
        double dy = other->_pos_Y - car->_pos_Y;
        double along = fabs(dx * cos(car->_yaw) + dy * sin(car->_yaw));
        near = along <= bodies + besideAhead + (bendAhead - besideAhead) * bend + hold;
    }
    beside = near ? beside | bit : beside & ~bit;
    return near;
}

double lateralSafety(int index, tCarElt *car, tSituation *s, double wanted, double *speedFactor, bool *held)
{
    bool passing = drivers[index].passing >= 0;
    double pos = car->_distFromStartLine;
    double mine = car->_trkPos.toMiddle;
    double low = sampled(model.rightBound, pos);
    double high = sampled(model.leftBound, pos);
    const Forecast &me = forecasts[index];
    bool squeezed = false;
    bool crowded = false;
    bool giving = false;
    bool beside = false;
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || passingBy(index, i) || !activeCar(s, i) || ghostCar(i))
            continue;
        if (drivers[i].pit != PIT_NONE && drivers[i].pit != PIT_APPROACH && drivers[i].pit != PIT_EXIT)
            continue;
        tCarElt *other = s->cars[i];
        const Forecast &f = forecasts[i];
        double gap = delta(pos, other->_distFromStartLine);
        if (attackerBehind(s, index, i, gap))
            continue;
        double bodies = me.halfLong[0] + f.halfLong[0];
        if (passing ? fabs(gap) > bodies / alongScale(pos, mine) : !besideMe(index, i, car, other, gap, bodies))
            continue;
        bool racer = racingHuman(s, index, i);
        double side = me.halfLat[0] + f.halfLat[0] + hardClearance + (racer ? 0.0 : slowMargin(me.v[0]));
        bool level = racer && earnedRoom(s, i, index) && earnedRoom(s, index, i);
        double keep = side + (level ? levelRoom : 0.0);
        double lateral = other->_trkPos.toMiddle;
        if (lateral > mine)
            high = std::min(high, racer ? std::max(lateral - keep, mine) : lateral - side);
        else
            low = std::max(low, racer ? std::min(lateral + keep, mine) : lateral + side);
        beside = beside || (level && fabs(lateral - mine) < keep);
        squeezed = squeezed || !racer;
        giving = giving || (racer && !roomFor(s, index, i) && fabs(lateral - mine) < side);
        crowded = true;
    }
    bool lift = squeezed && (wet(drivers[index]) || sdRaceControlRacingHeld() || slowCornerAhead(drivers[index], pos, me.v[0]));
    if (giving)
        *speedFactor = std::min(*speedFactor, yieldLift);
    else if (lift || (crowded && high - low < squeezeRoom))
        *speedFactor = std::min(*speedFactor, squeezeLift);
    double chosen = low > high ? (low + high) * 0.5 : std::max(low, std::min(high, wanted));
    if (me.v[0] < squeezeCrawl && clampLateral(pos, mine) != mine)
        chosen = clampLateral(pos, chosen);
    *held = beside && chosen != wanted;
    return chosen;
}

bool holdsInside(int index, tCarElt *car, tSituation *s)
{
    double pos = car->_distFromStartLine;
    int corner = nextCornerSide(pos, 160.0);
    if (corner == 0)
        return false;
    const Forecast &me = forecasts[index];
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i) || drivers[i].pit != PIT_NONE)
            continue;
        const Forecast &f = forecasts[i];
        double gap = delta(pos, f.s[0]);
        double lateral = (f.l[0] - me.l[0]) * corner;
        if (fabs(gap) < me.halfLong[0] + f.halfLong[0] + 2.0 && lateral < -(me.halfLat[0] + f.halfLat[0] + hardClearance))
            return true;
    }
    return false;
}

bool behindPitWall(tCarElt *car)
{
    return model.pit.side * (car->_trkPos.toMiddle + pitShift(car->_distFromStartLine)) > model.pit.pitWall;
}

bool inBoxRow(tCarElt *car)
{
    const PitLayout &p = model.pit;
    double at = car->_distFromStartLine;
    return onArc(at, p.wallStart, p.wallEnd) && fabs(car->_trkPos.toMiddle + pitShift(at) - p.side * p.boxLateral) < boxRowHalf;
}

bool crewOutFor(int i, tSituation *s)
{
    tCarElt *car = s->cars[i];
    if (human(i))
        return sdAiInPitLaneAt(car);
    return drivers[i].pit >= PIT_LANE && drivers[i].pit <= PIT_RELEASE && !drivers[i].driveThrough;
}

bool boxesBusy(int index, tSituation *s, double from, double reach)
{
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i))
            continue;
        tCarElt *other = s->cars[i];
        double car = delta(from, other->_distFromStartLine);
        if (inBoxRow(other) && car > busyFrom && car < reach)
            return true;
        double crew = delta(from, stopBox(drivers[i]));
        if (crewOutFor(i, s) && crew > busyFrom && crew < reach)
            return true;
    }
    return false;
}

bool sameBox(int a, int b)
{
    return fabs(delta(stopBox(drivers[a]), stopBox(drivers[b]))) < 1.0;
}

bool merged(tCarElt *car, double box, double stretch)
{
    double at = car->_distFromStartLine;
    double row = boxLateralAt(box);
    double out = fabs(car->_trkPos.toMiddle - row);
    return out > fabs(row - sampled(model.pitLateral, at)) - mergedLateral || delta(box, at) > releaseStraight + releaseRun * stretch + clearPast;
}

bool releasing(int j, tSituation *s, double *box, double *left)
{
    if (!activeCar(s, j) || ghostCar(j))
        return false;
    const Driver &d = drivers[j];
    *box = stopBox(d);
    *left = 0;
    if (human(j))
    {
        const HumanPit &pit = pitOf(j);
        if (pit.phase == HUMAN_SERVICE)
            *left = pit.left;
        return (pit.phase == HUMAN_SERVICE && pit.left < 1e8) || (pit.phase == HUMAN_RELEASE && !merged(s->cars[j], *box, d.turnStretch));
    }
    if (d.pit == PIT_STOPPED && d.autoRelease)
    {
        *left = d.serviced ? std::max(0.0, d.holdClock) : std::max(0.0, d.pitClock) + releaseSettle;
        return true;
    }
    return d.pit == PIT_RELEASE && !merged(s->cars[j], *box, d.turnStretch);
}

double headingTo(int i)
{
    const Driver &d = drivers[i];
    if (human(i))
    {
        int phase = pitOf(i).phase;
        if (phase == HUMAN_ENTERING || phase == HUMAN_BOXING)
            return stopBox(d);
        return phase == HUMAN_RELEASE || phase == HUMAN_LEAVING ? model.pit.exit : -1.0;
    }
    if (d.pit == PIT_APPROACH || d.pit == PIT_LANE || d.pit == PIT_BOXING)
        return d.driveThrough ? model.pit.exit : stopBox(d);
    return d.pit == PIT_RELEASE || d.pit == PIT_EXIT ? model.pit.exit : -1.0;
}

bool passes(int i, tSituation *s, double box)
{
    double to = headingTo(i);
    if (to < 0)
        return false;
    double pos = s->cars[i]->_distFromStartLine;
    double gap = delta(pos, box);
    return gap > -clearPast && delta(pos, to) > gap + 1.0;
}

double wetLimp(const Driver &driver)
{
    return limping(driver) && driver.rain ? limpGrip : 1.0;
}

double entryLimp(const Driver &driver)
{
    return limping(driver) && !driver.rain && sdEntryRoadSpans(model.pit.entry) ? limpGrip : 1.0;
}

double pathGrip(const Driver &driver)
{
    return pitGrip(driver) * wetLimp(driver);
}

double roadGrip(const Driver &driver)
{
    return pathGrip(driver) * entryLimp(driver);
}

double pitLimit(const Driver &driver, tCarElt *car)
{
    double limit = model.pit.speedLimit / 3.6 - 0.4;
    double d = car->_trkPos.toMiddle - sampled(model.line, car->_distFromStartLine);
    return limit * wetScale(driver, limit, d);
}

double yieldCap(int index, tCarElt *car, tSituation *s)
{
    double cap = 1e9;
    double pos = car->_distFromStartLine;
    double v = std::max(4.0, (double)car->_speed_x);
    for (int j = 0; j < s->_ncars; j++)
    {
        double box = 0, left = 0;
        if (j == index || sameBox(index, j) || !releasing(j, s, &box, &left) || !passes(index, s, box))
            continue;
        tCarElt *other = s->cars[j];
        double at = other->_distFromStartLine;
        double gap = delta(pos, (delta(box, at) > 0 ? at : box) - yieldBehind);
        if (left > 0)
        {
            if (gap < 0 || (delta(pos, box) + clearPast) / v < left - releaseMargin)
                continue;
                cap = std::min(cap, sqrt(2.0 * yieldDecel * pitGrip(drivers[index]) * gap));
            continue;
        }
        if (delta(at, pos) > -0.5 * (car->_dimension_x + other->_dimension_x))
            continue;
        double moving = std::max(0.0, (double)other->_speed_x);
        double follow = gap > 0 ? sqrt(2.0 * yieldDecel * pitGrip(drivers[index]) * gap) + moving : moving * std::max(0.0, 1.0 + gap / yieldBehind);
        cap = std::min(cap, follow);
    }
    return cap;
}

bool releaseClear(int index, tSituation *s)
{
    double box = stopBox(drivers[index]);
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i) || sameBox(index, i) || !passes(i, s, box))
            continue;
        tCarElt *other = s->cars[i];
        double v = std::max(0.0, (double)other->_speed_x);
        if (v < 1.0)
            continue;
        double stops = v * v / (2.0 * (human(i) ? humanReach : stopReach));
        if (delta(other->_distFromStartLine, box) - stops < tailGap)
            return false;
    }
    return true;
}

bool holds(int j, tSituation *s, double box, double mine)
{
    double left = -delta(s->cars[j]->_distFromStartLine, box);
    if (human(j))
        return pitOf(j).phase == HUMAN_SERVICE || (pitOf(j).phase == HUMAN_BOXING && -left < mine + contestMargin) || (pitOf(j).phase == HUMAN_RELEASE && left < boxLeft);
    const Driver &d = drivers[j];
    return d.pit == PIT_STOPPED || (d.pit == PIT_BOXING && !d.stacked) || (d.pit == PIT_RELEASE && left < boxLeft);
}

bool claims(int j, tSituation *s, double box, double mine)
{
    if (holds(j, s, box, mine))
        return true;
    double toBox = delta(s->cars[j]->_distFromStartLine, box);
    if (human(j))
        return pitOf(j).phase == HUMAN_ENTERING && toBox < mine + contestMargin;
    const Driver &d = drivers[j];
    return d.pit == PIT_LANE && !d.driveThrough && toBox < mine;
}

bool boxTaken(int index, tSituation *s, bool deciding)
{
    double box = stopBox(drivers[index]);
    double mine = delta(s->cars[index]->_distFromStartLine, box);
    for (int j = 0; j < s->_ncars; j++)
    {
        if (j == index || !activeCar(s, j) || ghostCar(j) || !sameBox(index, j))
            continue;
        if (deciding ? claims(j, s, box, mine) : holds(j, s, box, mine))
            return true;
    }
    return false;
}

double conflictSpeed(int index, tCarElt *car, tSituation *s, double target)
{
    const Forecast &me = forecasts[index];
    double v = me.v[0];
    double limit = target;
    int waits = -1;
    const auto lower = [&](int i, double next) {
        if (next < limit)
            waits = i;
        limit = std::min(limit, next);
    };
    bool passing = drivers[index].passing >= 0;
    bool inPit = drivers[index].pit != PIT_NONE;
    double grip = inPit ? roadGrip(drivers[index]) : 1.0;
    double wetGap = wetQueueGap * (1.0 - grip);
    bool opening = !inPit && drivers[index].task == AI_RACE && drivers[index].opening && car->_distFromStartLine < firstLapDistance;
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || (ghostCar(i) && !inPit))
            continue;
        if (!inPit && drivers[i].pit != PIT_NONE && drivers[i].pit != PIT_APPROACH && drivers[i].pit != PIT_EXIT)
            continue;
        const Forecast &f = forecasts[i];
        double gap = delta(me.s[0], f.s[0]);
        double tie = passing ? 0.0 : 0.6;
        bool rivalLeads = gap > tie || (gap >= -tie && i < index);
        if (!rivalLeads || gap > 200.0)
            continue;
        bool hazard = passingBy(index, i);
        double stopGap = hazard ? passStopGap : 0.0;
        bool racer = !inPit && !hazard && racingHuman(s, index, i);
        bool level = racer && roomFor(s, index, i);
        bool rivalGivesRoom = !inPit && !passing && (!human(i) || level) && drivers[i].pit == PIT_NONE && sdRaceControlSinceSignal(s) > openingLapTime;
        double claimReach = (me.halfLong[0] + f.halfLong[0] + 3.0) / alongScale(f.s[0], f.l[0]);
        double claimSide = me.halfLat[0] + f.halfLat[0] + hardClearance + (level ? 0.0 : slowMargin(f.v[0]));
        if (rivalGivesRoom && gap < claimReach && fabs(f.l[0] - me.l[0]) >= claimSide)
            continue;
        for (int k = 0; k <= conflictSteps; k++)
        {
            double t = k * planStep;
            double ahead = gap + (f.s[k] - f.s[0]);
            double travelled = me.s[k] - me.s[0];
            double side = me.halfLat[k] + f.halfLat[k] + (inPit ? pitClearance : hazard ? passMargin : hardClearance + (level || (opening && k == 0) ? 0.0 : slowMargin(me.v[k])));
            if (fabs(f.l[k] - me.l[k]) >= side)
                continue;
            double reach = (me.halfLong[k] + f.halfLong[k] + 0.8 + v * 0.015) / alongScale(me.s[k], opening ? (me.l[k] + f.l[k]) * 0.5 : me.l[k]) + stopGap + wetGap;
            if (ahead - travelled > reach && k > 0)
                continue;
            double room = ahead - reach;
            if (k == 0)
            {
                bool blocked = fabs(f.l[0] - me.l[0]) < me.halfLat[0] + f.halfLat[0] + 0.2 && f.v[0] <= crawlRivalSpeed && !(hazard && (room + stopGap > passTouch || fabs(drivers[index].passGoal - f.l[0]) > fabs(me.l[0] - f.l[0]) + passTouch));
                double backOff = racer || (opening && f.v[0] > v) ? v : v * overlapBackOff;
                lower(i, room <= 0 ? std::max(std::min(f.v[0] - 0.5, backOff), blocked ? 0.0 : crawlSpeed) : sqrt(std::max(0.0, f.v[0] * f.v[0] + 30.0 * grip * room)));
                break;
            }
            double average = std::max(0.0, room) / t;
            if (average < v)
            {
                double decel = 2.0 * (v - average) / t;
                lower(i, std::max(v - decel * 0.25, opening ? mergeFloor * f.v[k] : 0.0));
            }
            break;
        }
    }
    drivers[index].waits = limit <= crawlSpeed ? waits : -1;
    return std::max(0.0, limit);
}

double dryness(double grip)
{
    return std::max(0.0, (grip - boxCareFull) / (1.0 - boxCareFull));
}

double mergeChord(double grip)
{
    return boxChord + (pitMergeChord - boxChord) * dryness(grip);
}

template <class Path>
double pathSpeedCap(double limit, double pos, Path pathAt, double grip, double chord, double limp = 1.0)
{
    double cap = limit;
    double held = grip * limp;
    double bend = sqrt(limp) * (1.0 - wetRoadCare * (1.0 - limp));
    double care = 1.0 - wetRoadCare * (1.0 - grip);
    double share = grip * care * care;
    for (double d = 0.0; d <= pitMergeLook / held; d += 4.0)
    {
        double run = realRun(pos, d);
        if (2.0 * brakeFloor * held * held * run >= limit * limit)
            break;
        double at = pos + d;
        double ax, ay, bx, by, cx, cy;
        globalPoint(at - chord, pathAt(at - chord), &ax, &ay);
        globalPoint(at, pathAt(at), &bx, &by);
        globalPoint(at + chord, pathAt(at + chord), &cx, &cy);
        double corner = cornerSpeed(curvatureOf(ax, ay, bx, by, cx, cy) / share, slowGrip) * bend;
        cap = std::min(cap, sqrt(corner * corner + 2.0 * brakeLimit(corner, 0.0) * held * held * run));
    }
    return cap;
}

double approachCap(const Driver &driver, double wanted, double limit, double pos, double run)
{
    double grip = pathGrip(driver);
    double limp = entryLimp(driver);
    return pathSpeedCap(std::min(wanted, limiterCap(limit, grip * limp, run)), pos, approachPath, grip, mergeChord(grip), limp);
}

double mergeSpeedCap(const Driver &driver, double pos)
{
    double grip = pitGrip(driver);
    return pathSpeedCap(topSpeed, pos, [](double at) { return sampled(model.pitLateral, at); }, grip, mergeChord(grip));
}

template <class Path>
double laneCap(const Driver &driver, double limit, double pos, Path pathAt)
{
    double grip = pitGrip(driver);
    if (limping(driver) && !driver.rain)
        return pathSpeedCap(limit, pos, pathAt, grip, boxChord, limpLaneGrip);
    if (grip >= 1.0)
        return limit;
    double cap = pathSpeedCap(limit, pos, pathAt, grip, boxChord);
    return cap + (limit - cap) * dryness(grip);
}

template <class Path>
double steerFor(Driver &driver, tCarElt *car, double targetLateral, Path pathAt, double dt)
{
    double v = std::max(2.0, (double)car->_speed_x);
    double pos = car->_distFromStartLine;
    double road = driver.pit == PIT_NONE ? 1.0 : sdEntryRoadScale(pos, car->_trkPos.toMiddle);
    double preview = pos + v * previewTime * road;
    double spread = std::max(2.0, v * 0.05) * road;
    double ax, ay, bx, by, cx, cy;
    globalPoint(preview - spread, pathAt(preview - spread), &ax, &ay);
    globalPoint(preview, pathAt(preview), &bx, &by);
    globalPoint(preview + spread, pathAt(preview + spread), &cx, &cy);
    double pathHeading = atan2(cy - ay, cx - ax);
    double k = curvatureOf(ax, ay, bx, by, cx, cy);
    double beta = atan2((double)car->_speed_y, v);
    double error = pathHeading - (car->_yaw + beta);
    NORM_PI_PI(error);
    double lateralError = targetLateral - car->_trkPos.toMiddle;
    double feed = atan(wheelbase * k);
    double grip = driver.pit == PIT_NONE ? 1.0 : pathGrip(driver);
    double limp = driver.pit == PIT_APPROACH ? entryLimp(driver) : 1.0;
    double slow = std::max(0.0, std::min(1.0, (pullFast - v) / (pullFast - pullSlow)));
    double angle = feed + headingGain * error + atan(stanleyGain * limp * (grip + (1.0 - grip) * slow) * lateralError / (v + stanleySoft)) - yawDamping * (car->_yaw_rate - v * k) / std::max(v, 10.0) * 10.0;
    double reach = atan(wheelbase * lateralLimit(v) * grip * 1.3 / std::max(v * v, 1.0)) + 6.0 * PI / 180.0;
    angle = std::max(-reach, std::min(reach, angle));
    bool rotatingAway = car->_yaw_rate * beta < 0 && (double)car->_speed_x > slideCatchSpeed;
    driver.slide = rotatingAway ? std::max(0.0, std::min(1.0, (fabs(beta) - slideCatchFrom) / slideCatchSpan)) : 0.0;
    angle += (beta * slideCatchGain - angle) * driver.slide;
    double wanted = std::max(-1.0, std::min(1.0, angle / car->_steerLock));
    double step = steerRateLimit * dt;
    driver.steer += std::max(-step, std::min(step, wanted - driver.steer));
    return driver.steer;
}

int chooseGear(tCarElt *car)
{
    int gear = car->_gear;
    double radius = car->_wheelRadius(REAR_RGT);
    double v = std::max(0.0, (double)car->_speed_x);
    if (gear < 1)
        return 1;
    double red = car->_enginerpmRedLine;
    double now = v / radius * car->_gearRatio[gear + car->_gearOffset];
    if (now > red * sdUpshiftShare && gear < car->_gearNb - 1)
        return gear + 1;
    if (gear > 1)
    {
        double below = v / radius * car->_gearRatio[gear - 1 + car->_gearOffset];
        if (below < red * sdDownshiftShare)
            return gear - 1;
    }
    return gear;
}

double longSlip(tCarElt *car, int i)
{
    return car->_wheelSlipAccel(i) / std::max(1.0, (double)fabs(car->_speed_x));
}

void applyPedals(Driver &driver, tCarElt *car, double target, double upcoming, double dt)
{
    double v = (double)car->_speed_x;
    double edge = std::max(0.0, std::min(1.0, driver.push - 1.0));
    double brakeSlip = absSlip + overdriveAbs * edge;
    double spinSlip = tcSlip + overdriveTc * edge;
    double error = target - v;
    double decelNeeded = std::max(0.0, (v * v - upcoming * upcoming) / (2.0 * std::max(4.0, v * 0.25)));
    double capacity = std::max(5.0, brakeLimit(std::max(v, 1.0), 0.0, slowGrip, driver.wakeAero));
    double brake = 0;
    double accel = 0;
    if (error < -0.25 || decelNeeded > capacity * 0.2)
    {
        brake = std::max(0.0, std::min(1.0, std::max(decelNeeded / capacity, -error * 0.28)));
    }
    else
    {
        accel = std::max(0.0, std::min(1.0, 0.25 + error * 0.5));
    }
    car->ctrl.singleWheelBrakeMode = 1;
    double commands[4];
    for (int i = 0; i < 4; i++)
    {
        double excess = fabs(v) > 2.0 ? longSlip(car, i) - brakeSlip : -1.0;
        driver.wheelBrake[i] = excess > 0 ? std::max(0.05, driver.wheelBrake[i] - 30.0 * excess * dt / brakeSlip)
                                          : std::min(1.0, driver.wheelBrake[i] + 8.0 * dt);
        commands[i] = std::min(brake, driver.wheelBrake[i]);
    }
    car->ctrl.brakeFrontRightCmd = (tdble)commands[FRNT_RGT];
    car->ctrl.brakeFrontLeftCmd = (tdble)commands[FRNT_LFT];
    car->ctrl.brakeRearRightCmd = (tdble)commands[REAR_RGT];
    car->ctrl.brakeRearLeftCmd = (tdble)commands[REAR_LFT];
    double spin = std::max(-longSlip(car, REAR_RGT), -longSlip(car, REAR_LFT));
    double latSlip = std::max(fabs(car->_wheelSlipSide(REAR_RGT)), fabs(car->_wheelSlipSide(REAR_LFT))) / std::max(4.0, fabs(v));
    double slip = hypot(std::max(0.0, spin), latSlip);
    double spinExcess = fabs(v) > 3.0 ? slip - spinSlip : -1.0;
    driver.tractionLimit = spinExcess > 0 ? std::max(0.08, driver.tractionLimit - 26.0 * spinExcess * dt / spinSlip)
                                          : std::min(1.0, driver.tractionLimit + 2.0 * dt);
    car->_brakeCmd = (tdble)brake;
    car->_accelCmd = (tdble)(std::min(accel, driver.tractionLimit) * (1.0 - driver.slide));
}

template <class Path>
void steerAndGo(int index, Driver &driver, tCarElt *car, tSituation *s, Path pathAt, double speed, double soon, double dt)
{
    double limit = conflictSpeed(index, car, s, speed);
    car->_steerCmd = (tdble)steerFor(driver, car, pathAt(car->_distFromStartLine), pathAt, dt);
    applyPedals(driver, car, limit, std::min(limit, soon), dt);
    car->_gearCmd = chooseGear(car);
}

void hold(tCarElt *car)
{
    car->ctrl.singleWheelBrakeMode = 0;
    car->_brakeCmd = 1.0f;
    car->_accelCmd = 0.0f;
    car->_clutchCmd = 0.0f;
    car->_gearCmd = 1;
    car->_steerCmd = 0.0f;
}

bool trafficComing(int index, tCarElt *car, tSituation *s)
{
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i) || drivers[i].pit != PIT_NONE)
            continue;
        tCarElt *other = s->cars[i];
        double behind = delta(other->_distFromStartLine, car->_distFromStartLine);
        if (behind > -3.0 && behind < rejoinLook && other->_speed_x > 8.0)
            return true;
    }
    return false;
}

bool carBehindTail(int index, tCarElt *car, tSituation *s, double reach = reverseClear)
{
    double hx = cos(car->_yaw), hy = sin(car->_yaw);
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i))
            continue;
        double dx = s->cars[i]->_pos_X - car->_pos_X;
        double dy = s->cars[i]->_pos_Y - car->_pos_Y;
        if (hypot(dx, dy) < reach && dx * hx + dy * hy < 0)
            return true;
    }
    return false;
}

double tailRoom(int index, tCarElt *car, tSituation *s)
{
    double hx = cos(car->_yaw), hy = sin(car->_yaw);
    double half = car->_dimension_x * 0.5;
    double room = 1e9;
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i))
            continue;
        tCarElt *other = s->cars[i];
        double dx = other->_pos_X - car->_pos_X;
        double dy = other->_pos_Y - car->_pos_Y;
        double back = -(dx * hx + dy * hy);
        double halfSide, halfBack;
        bodyExtent(other->_yaw - car->_yaw, other->_dimension_x, other->_dimension_y, &halfSide, &halfBack);
        if (back > 0 && fabs(dy * hx - dx * hy) < halfSide + car->_dimension_y * 0.5 + tailSide)
            room = std::min(room, back - half - halfBack);
    }
    return room;
}

double soakedPush(tCarElt *car)
{
    double right = fabs(car->_wheelSpinVel(REAR_RGT) * car->_wheelRadius(REAR_RGT));
    double left = fabs(car->_wheelSpinVel(REAR_LFT) * car->_wheelRadius(REAR_LFT));
    double spin = std::max(right, left) - fabs((double)car->_speed_x);
    return std::max(0.0, std::min(1.0, 1.0 - spin / soakedSpin));
}

bool recover(int index, Driver &driver, tCarElt *car, tSituation *s, double dt, double beyond)
{
    double angle = relativeYaw(car);
    double v = (double)car->_speed_x;
    bool soaked = driver.water > 0;
    double push = soaked ? soakedPush(car) : 1.0;
    bool wrongWay = fabs(angle) > (soaked && driver.rejoinClock > 0 ? turnedEnough : wrongWayFrom);
    bool stopped = fabs(v) < 2.0 && sdRaceControlSinceSignal(s) > 0;
    driver.stuckClock = stopped || (wrongWay && !soaked) ? driver.stuckClock + dt : 0.0;
    bool lost = wrongWay || (driver.reverseClock > 0);
    driver.rejoinClock = lost ? driver.rejoinClock + dt : 0.0;
    if (lost && driver.rejoinClock < rejoinWait && fabs(v) < 6.0 && trafficComing(index, car, s))
    {
        hold(car);
        return true;
    }
    if (driver.reverseClock > 0)
    {
        driver.reverseClock = tailRoom(index, car, s) < tailStop + tailBraking * fabs(v) ? 0.0 : driver.reverseClock - dt;
        driver.stuckClock = 0;
        driver.wedgeClock = 0;
        car->ctrl.singleWheelBrakeMode = 0;
        car->_gearCmd = -1;
        car->_accelCmd = (tdble)(0.45 * push);
        car->_brakeCmd = 0.0f;
        car->_steerCmd = (tdble)std::max(-1.0, std::min(1.0, angle * (soaked && v > 0.5 ? -1.2 : 1.2)));
        return true;
    }
    bool wedged = driver.wedgeClock > wedgeHold && tailRoom(index, car, s) > tailStart && (driver.wedgeClock > wedgeWait || !trafficComing(index, car, s));
    if (wedged || (driver.stuckClock > 2.5 && (wrongWay || beyond > 0.5) && !carBehindTail(index, car, s)))
    {
        driver.stuckClock = 0;
        driver.reverseClock = 2.2;
        return true;
    }
    if (wrongWay)
    {
        car->ctrl.singleWheelBrakeMode = 0;
        car->_gearCmd = 1;
        bool rollsBack = soaked && v < -0.5;
        bool tooFast = soaked && v > sqrt(driver.grip * G * soakedCircle);
        car->_accelCmd = tooFast ? 0.0f : (tdble)(0.35 * push);
        car->_brakeCmd = 0.0f;
        car->_steerCmd = (tdble)((angle > 0) == rollsBack ? 1.0 : -1.0);
        return true;
    }
    if (soaked && beyond > soakedRough)
        driver.crawlClock = std::max(driver.crawlClock, crawlPatience + dt);
    if (soaked && fabs(v) < soakedSlow && (beyond > 1.0 || fabs(angle) > turnedEnough))
        driver.tractionLimit = std::min(driver.tractionLimit, push);
    return false;
}

double outLapHold(int index, tCarElt *car, tSituation *s)
{
    double pos = wrap(car->_distFromStartLine);
    if (pos < model.length * outLapHoldFrom || pos > model.length - outLapFinalRun)
        return 1.0;
    double closest = 1e9;
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i) || drivers[i].pit != PIT_NONE)
            continue;
        double gap = delta(pos, s->cars[i]->_distFromStartLine);
        if (gap > 0)
            closest = std::min(closest, gap);
    }
    if (closest > outLapGapDistance)
        return 1.0;
    return outLapHoldSpeed + (1.0 - outLapHoldSpeed) * closest / outLapGapDistance;
}

bool pitUnwind(int index, Driver &driver, tCarElt *car, tSituation *s, double dt)
{
    double angle = relativeYaw(car);
    bool skewed = fabs(angle) > pitSkew && fabs((double)car->_speed_x) < pitStuckSpeed;
    driver.stuckClock = skewed ? driver.stuckClock + dt : 0.0;
    if (driver.reverseClock > 0)
    {
        driver.reverseClock -= dt;
        car->ctrl.singleWheelBrakeMode = 0;
        car->_gearCmd = -1;
        car->_accelCmd = 0.4f;
        car->_brakeCmd = 0.0f;
        car->_steerCmd = (tdble)std::max(-1.0, std::min(1.0, angle * 1.2));
        return true;
    }
    if (driver.stuckClock < pitStuckTime || carBehindTail(index, car, s, pitTailClear))
        return false;
    driver.stuckClock = 0;
    driver.reverseClock = pitReverseTime;
    return true;
}

void boxIn(int index, Driver &driver, tCarElt *car, tSituation *s, double limit, double dt)
{
    double pos = car->_distFromStartLine;
    double v = std::max(0.0, (double)car->_speed_x);
    double box = stopBox(driver);
    bool queued = boxTaken(index, s, false);
    double toMark = wrap(box - (queued ? stackGap : 0.0) - pos);
    const auto path = [&](double at) { return boxingPath(driver, at); };
    double cap = std::min(laneCap(driver, limit, pos, path), yieldCap(index, car, s));
    double decel = stopDecel * pitGrip(driver);
    double speed = std::min(cap, sqrt(2.0 * decel * std::max(0.0, toMark)) + 0.4);
    steerAndGo(index, driver, car, s, path, speed, std::min(cap, sqrt(2.0 * decel * std::max(0.0, toMark - v * 0.25))), dt);
    if (toMark < model.length / 2 && toMark >= 0.6 && (toMark >= 1.6 || v >= 1.2))
        return;
    hold(car);
    if (queued)
        return;
    driver.pit = PIT_STOPPED;
    driver.pitClock = driver.pitTime;
    driver.serviced = false;
    driver.stacked = false;
}

void serveStop(int index, Driver &driver, tCarElt *car, tSituation *s, double dt)
{
    hold(car);
    driver.pitClock -= dt;
    if (driver.pitClock <= 0 && !driver.serviced)
    {
        driver.serviced = true;
        if (!driver.noService)
            sdServiceCar(index, driver.pitCompound);
        if (driver.rain)
            readGrip(index, driver, car);
        driver.pitDone = true;
        driver.holdClock = releaseSettle;
    }
    if (!driver.serviced || !driver.autoRelease)
        return;
    driver.holdClock -= dt;
    if (driver.holdClock <= 0 && releaseClear(index, s))
    {
        driver.turnStretch = stretchOf(pitGrip(driver));
        driver.tightExit = boxesBusy(index, s, stopBox(driver), busyAhead * driver.turnStretch);
        driver.pit = PIT_RELEASE;
    }
}

bool turnsIn(const Driver &driver, tCarElt *car, double pos)
{
    double left = wrap(model.pit.entry - pos);
    if (left >= pitPendingDistance || trackBeyond(car) >= 1.0 || fabs(relativeYaw(car)) >= 0.5 || car->_speed_x <= 5.0)
        return false;
    if (left > pitPendingDistance - pitLateCall)
        return true;
    double cap = approachCap(driver, topSpeed, pitLimit(driver, car), pos, toLimiter(pos));
    double time = left / car->_speed_x;
    double reach = pitLateOffset + pitLateShift * roadGrip(driver) * time * time;
    return fabs(car->_trkPos.toMiddle - approachPath(pos)) < reach && car->_speed_x < cap;
}

void stayOut(Driver &driver, tCarElt *car)
{
    driver.pit = PIT_NONE;
    driver.pitPending = true;
    driver.lane = car->_trkPos.toMiddle - sampled(model.line, car->_distFromStartLine);
    driver.laneTarget = 0;
}

void drivePit(int index, Driver &driver, tCarElt *car, tSituation *s, double dt)
{
    const PitLayout &p = model.pit;
    double pos = car->_distFromStartLine;
    double v = std::max(0.0, (double)car->_speed_x);
    double limit = pitLimit(driver, car);
    double box = stopBox(driver);
    double toBox = wrap(box - pos);
    const auto lanePath = [&](double at) { return sampled(model.pitLateral, at); };
    if (driver.pit != PIT_STOPPED && pitUnwind(index, driver, car, s, dt))
        return;
    if (driver.pit == PIT_APPROACH)
    {
        const auto path = [&](double at) { return approachPath(at); };
        double ahead = pos + std::max(4.0, v * 0.25);
        double speed = approachCap(driver, targetSpeedAt(driver, pos, 0.0), limit, pos, toLimiter(pos));
        double soon = approachCap(driver, targetSpeedAt(driver, ahead, 0.0), limit, ahead, toLimiter(pos, v * 0.25));
        steerAndGo(index, driver, car, s, path, speed, soon, dt);
        const auto across = [&](double at) { return pitSolid(at) + approachClear - p.side * (car->_trkPos.toMiddle + pitShift(pos)); };
        const auto beyond = [&](double at) { return onArc(pos, at - approachCheck, at) && across(at) > wrap(at - pos) * approachSlope; };
        bool reached = across(onArc(pos, p.wallStart, p.wallEnd) ? pos : p.wallStart) < 0;
        bool hopeless = beyond(p.wallStart) || beyond(p.deckStart + p.deckRamp);
        bool missed = onArc(pos, p.wallStart - 18.0, p.wallEnd) && !reached;
        if (sdEntryRoadSpans(p.entry))
        {
            double gate = p.entry + gateAfter;
            hopeless = onArc(pos, gate - approachCheck, gate) && sdEntryRoadEdge(gate) + gateClear - car->_trkPos.toMiddle > wrap(gate - pos) * approachSlope;
            missed = onArc(pos, gate, p.wallEnd) && !sdAiInPitLaneAt(car);
        }
        if (missed || hopeless)
        {
            stayOut(driver, car);
            return;
        }
        if (onArc(pos, p.limitStart - 6.0, p.wallEnd))
            driver.pit = PIT_LANE;
        return;
    }
    if (driver.pit == PIT_LANE)
    {
        if (onArc(pos, p.wallStart, p.wallEnd) && !behindPitWall(car))
        {
            stayOut(driver, car);
            return;
        }
        if (driver.driveThrough)
        {
            driver.pit = PIT_EXIT;
            return;
        }
        bool tight = delta(p.garageStart, box) < openingRun || boxesBusy(index, s, wrap(box - busyBefore - busyFrom), busyBefore);
        if (toBox < (tight ? stopRun : turnRun))
        {
            driver.tightEntry = tight;
            driver.stacked = boxTaken(index, s, true);
            double gap = driver.stacked ? stackGap : 0.0;
            double lead = std::min(turnRun, std::max(tightRun, delta(p.garageStart, box) + garageApproach));
            driver.turnLead = tight ? std::min(stopRun - gap, tightRun / pitGrip(driver)) : std::max(tightRun, lead - gap);
            driver.pit = PIT_BOXING;
        }
        double cap = std::min(laneCap(driver, limit, pos, lanePath), yieldCap(index, car, s));
        steerAndGo(index, driver, car, s, lanePath, cap, std::min(cap, toBox < stopRun + 8.0 ? sqrt(2.0 * stopDecel * pitGrip(driver) * std::max(0.0, toBox)) : limit), dt);
        return;
    }
    if (driver.pit == PIT_BOXING)
    {
        boxIn(index, driver, car, s, limit, dt);
        return;
    }
    if (driver.pit == PIT_STOPPED)
    {
        serveStop(index, driver, car, s, dt);
        return;
    }
    if (driver.pit == PIT_RELEASE)
    {
        const auto path = [&](double at) { return releasePath(driver, at); };
        double cap = std::min(laneCap(driver, limit, pos, path), yieldCap(index, car, s));
        steerAndGo(index, driver, car, s, path, cap, cap, dt);
        if (delta(box, pos) > releaseLength(driver))
            driver.pit = PIT_EXIT;
        return;
    }
    if (driver.pit == PIT_EXIT)
    {
        bool inLimit = onArc(pos, p.entry, p.wallEnd);
        double cap = inLimit ? std::min(laneCap(driver, limit, pos, lanePath), yieldCap(index, car, s)) : 1e9;
        double offLine = car->_trkPos.toMiddle - sampled(model.line, pos);
        double ahead = pos + std::max(4.0, v * 0.25);
        double speed = inLimit ? cap : std::min({45.0, targetSpeedAt(driver, pos, offLine), mergeSpeedCap(driver, pos)});
        double soon = inLimit ? cap : std::min({45.0, targetSpeedAt(driver, ahead, offLine), mergeSpeedCap(driver, ahead)});
        steerAndGo(index, driver, car, s, lanePath, speed, soon, dt);
        bool merged = wrap(pos - p.exit - pitMergeSamples * sampleStep) < 200.0;
        bool astray = wrap(pos - p.exit) < 200.0 && (v < pitStuckSpeed || fabs(relativeYaw(car)) > pitSkew);
        if (merged || astray)
        {
            driver.pit = PIT_NONE;
            driver.driveThrough = false;
            driver.noService = false;
            if (driver.deferredPit)
            {
                driver.deferredPit = false;
                sdAiRequestPit(index, driver.deferredCompound, driver.deferredTime);
            }
            driver.lane = car->_trkPos.toMiddle - sampled(model.line, pos);
            driver.laneTarget = driver.lane;
        }
    }
}

double matchedPush(Driver &driver, double dt)
{
    driver.deficitAge += dt;
    if (driver.deficitAge > matchLost || cautious(driver))
    {
        driver.deficitKnown = false;
        driver.match = std::max(0.0, driver.match - matchFade * dt);
    }
    return driver.match > 0.0 ? 1.0 + humanFightShare * driver.match : 0.0;
}

struct FightState
{
    bool chasing = false, chased = false, alongside = false, crowded = false;
    double attack = 0, defend = 0, humanAttack = 0, humanDefend = 0;
};

FightState readFight(int index, tCarElt *car, tSituation *s)
{
    FightState f;
    double pos = car->_distFromStartLine;
    double v = std::max(5.0, (double)car->_speed_x);
    const Forecast &me = forecasts[index];
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i) || sdAiInPitLane(i))
            continue;
        double gap = delta(pos, s->cars[i]->_distFromStartLine);
        double time = fabs(gap) / v;
        if (gap < 0 && drivers[i].blueFlag)
            continue;
        bool racer = racingHuman(s, index, i);
        double attack = gap > 0 && time < fightGapAhead ? ramp(attackFrom, attackFull, time) : 0.0;
        double defend = gap < 0 && time < defendGap ? ramp(defendGap, defendFull, time) : 0.0;
        f.chasing = f.chasing || (gap > 0 && time < fightGapAhead);
        f.chased = f.chased || (gap < 0 && time < fightGapBehind);
        (racer ? f.humanAttack : f.attack) = std::max(racer ? f.humanAttack : f.attack, attack);
        (racer ? f.humanDefend : f.defend) = std::max(racer ? f.humanDefend : f.defend, defend);
        f.alongside = f.alongside || (fabs(gap) < car->_dimension_x + overlapMargin && !racer);
        f.crowded = f.crowded || (gap > 0 && gap < crowdGap && fabs(forecasts[i].l[0] - me.l[0]) < me.halfLat[0] + forecasts[i].halfLat[0] + hardClearance);
    }
    return f;
}

void updatePush(int index, Driver &driver, tCarElt *car, tSituation *s, double dt)
{
    double pos = car->_distFromStartLine;
    double v = std::max(5.0, (double)car->_speed_x);
    double wanted = 0;
    bool capped = true;
    driver.opening = sdRaceControlSinceSignal(s) < openingLapTime;
    double matched = matchedPush(driver, dt);
    if (driver.task == AI_RACE && !driver.blueFlag && driver.caution >= 1.0 && !sdRaceControlRacingHeld())
    {
        FightState f = readFight(index, car, s);
        if (cautious(driver))
            wanted = f.chasing ? 1.0 : f.chased ? openingDefend : 0.0;
        else
        {
            bool slow = slowCornerAhead(driver, pos, v);
            bool aiCap = f.alongside || slow;
            bool humanCap = f.alongside || (f.crowded && slow);
            double aiPush = std::max(f.chasing ? 1.0 + f.attack : 0.0, f.defend > 0 ? 1.0 + defendEdge * f.defend : 0.0);
            double humanDefend = f.humanDefend > 0 ? (slow ? 1.0 : 1.0 + humanFightShare * f.humanDefend) : 0.0;
            double humanPush = std::max({f.humanAttack > 0 ? 1.0 + humanFightShare * f.humanAttack : 0.0, humanDefend, matched});
            aiPush = aiCap ? std::min(aiPush, 1.0) : aiPush;
            humanPush = humanCap ? std::min(humanPush, 1.0) : humanPush;
            wanted = std::max(aiPush, humanPush);
            capped = wanted <= 1.0 && (aiCap || (humanPush > 0.0 && humanCap));
        }
        double heat = sdTyresHeat(index);
        double margin = wanted > 1.0 ? fightHotMargin : hotMargin;
        if (heat > margin)
            wanted = std::max(0.0, wanted - (heat - margin) * hotBackOff);
    }
    if (capped)
        driver.push = std::min(driver.push, 1.0);
    double rate = wanted > driver.push ? pushRise : pushFall;
    double step = rate * dt;
    driver.push += std::max(-step, std::min(step, wanted - driver.push));
}

enum EnergyMode
{
    ENERGY_NONE,
    ENERGY_MEDIUM,
    ENERGY_HOTLAP,
    ENERGY_BOOST
};

const double energyStride = 6.0;
const double energyReach = 1600.0;
const double energyMass = 800.0;
const double energyDrag = 0.55;
const double energyPower = 565.0e3;
const double energyFloorSpeed = 10.0;
const double valueSpeed = 30.0;
const double valueExponent = 3.5;
const double rampTail = 3.5;
const double deployBar = 27.0;
const double barLow = 0.1;
const double barHigh = 3000.0;
const double chargeTarget = 0.5;
const double chargeSlope = 1.0;
const double chargeLearn = 4.0e-4;
const double learnJump = 50.0;
const double chargeFloor = 0.2;
const double fullKnee = 0.85;
const double fullSlope = 60.0;
const double fightGap = 0.5;
const double fightBar = 0.5;
const double humanFightGap = 1.0;
const double humanFightBar = 0.1;
const double fightFloor = 0.3;
const double pushBar = 5.4;
const double pushSlope = 5.0;
const double pushEnd = 0.05;

struct EnergyPlan
{
    double at = -1e9;
    double value = 0;
    double bar = deployBar;
    int lap = -1;
    double start = 1.0;
};

std::vector<EnergyPlan> energyPlans;

EnergyPlan &energyPlan(int index)
{
    if ((int)energyPlans.size() <= index)
        energyPlans.resize(index + 1);
    return energyPlans[index];
}

double deployValue(const Driver &driver, tCarElt *car)
{
    double s = car->_distFromStartLine;
    double v = std::max(energyFloorSpeed, (double)car->_speed_x);
    double value = 0, time = 0, tail = 0;
    for (double run = 0; run < energyReach && v <= targetSpeedAt(driver, s + run, driver.lane); run += energyStride)
    {
        double dt = energyStride / v;
        tail += value * std::min(dt, std::max(0.0, rampTail - time));
        value += energyStride * pow(valueSpeed / v, valueExponent);
        time += dt;
        double accel = energyPower / (energyMass * v) - energyDrag * v * v / energyMass;
        v = sqrt(std::max(1.0, v * v + 2.0 * accel * energyStride));
    }
    tail += value * std::max(0.0, rampTail - time);
    return value - tail / rampTail;
}

double fightBarScale(int index, const Driver &driver, tCarElt *car, double fighting)
{
    if (fighting <= boostPush || driver.blueFlag)
        return 1.0;
    tSituation *s = ReInfo->s;
    double v = std::max(energyFloorSpeed, (double)car->_speed_x);
    double scale = 1.0;
    for (int i = 0; i < s->_ncars; i++)
    {
        tCarElt *other = s->cars[i];
        if (i == index || abs(other->_pos - car->_pos) != 1 || !activeCar(s, i) || sdAiInPitLane(i))
            continue;
        double gap = delta(car->_distFromStartLine, other->_distFromStartLine);
        bool player = human(i);
        if ((gap > 0) == (other->_pos < car->_pos) && fabs(gap) < (player ? humanFightGap : fightGap) * v)
            scale = std::min(scale, player ? humanFightBar : fightBar);
    }
    return scale;
}

int raceEnergyMode(int index, const Driver &driver, tCarElt *car, double fighting)
{
    EnergyPlan &plan = energyPlan(index);
    double pos = car->_distFromStartLine;
    double soc = sdEnergyBatteryShare(index);
    double fight = fightBarScale(index, driver, car, fighting);
    double moved = fabs(delta(plan.at, pos));
    if (moved >= energyStride)
    {
        if (moved < learnJump && car->_laps >= 2 && fight >= 1.0)
            plan.bar = std::max(barLow, std::min(barHigh, plan.bar * exp(chargeLearn * (chargeTarget - soc) * moved)));
        plan.at = pos;
        plan.value = deployValue(driver, car);
    }
    if (soc < chargeFloor)
        return ENERGY_NONE;
    double bar = plan.bar * exp(chargeSlope * (chargeTarget - soc) - fullSlope * std::max(0.0, soc - fullKnee));
    if (soc > fightFloor)
        bar *= fight;
    return plan.value > bar ? ENERGY_BOOST : ENERGY_NONE;
}

int pushEnergyMode(int index, const Driver &driver, tCarElt *car)
{
    EnergyPlan &plan = energyPlan(index);
    double pos = car->_distFromStartLine;
    double soc = sdEnergyBatteryShare(index);
    if (car->_laps != plan.lap)
    {
        plan.lap = car->_laps;
        plan.start = soc;
    }
    if (fabs(delta(plan.at, pos)) >= energyStride)
    {
        plan.at = pos;
        plan.value = deployValue(driver, car);
    }
    double share = std::max(0.0, std::min(1.0, pos / std::max(1.0, model.length)));
    double line = plan.start + (pushEnd - plan.start) * share;
    return plan.value > pushBar * exp(pushSlope * (line - soc)) ? ENERGY_BOOST : ENERGY_NONE;
}

void updateEnergy(int index, Driver &driver, tCarElt *car, double fighting)
{
    int mode = ENERGY_MEDIUM;
    if (driver.task == AI_PUSH_LAP)
        mode = pushEnergyMode(index, driver, car);
    if (driver.task == AI_OUT_LAP || driver.task == AI_IN_LAP || driver.task == AI_COOL_DOWN)
        mode = ENERGY_NONE;
    if (driver.task == AI_RACE)
        mode = sdRaceControlNeutralised() ? ENERGY_NONE : raceEnergyMode(index, driver, car, fighting);
    sdEnergySetMode(index, mode);
}

}

double sdAiWrap(double distance)
{
    return wrap(distance);
}

double sdAiLength()
{
    return model.length;
}

bool sdAiLineLateral(double distance, double *lateral)
{
    if (!model.ready || model.count == 0)
        return false;
    *lateral = sampled(model.line, distance);
    return true;
}

void spreadGain(const std::vector<double> &knots, std::vector<double> &out)
{
    out.assign(model.count, 1.0);
    if (knots.empty())
        return;
    for (int i = 0; i < model.count; i++)
    {
        double x = (double)i / model.count * knots.size();
        int a = (int)x % knots.size();
        int b = (a + 1) % knots.size();
        out[i] = knots[a] + (knots[b] - knots[a]) * (x - floor(x));
    }
}

bool sdAiLoadTrack(tTrack *track)
{
    std::string path = std::string(GfDataDir()) + "tracks/circuit/" + track->internalname + "/ai.dat";
    auto data = readData(path.c_str());
    if (data.empty())
    {
        model.ready = false;
        return false;
    }
    model.track = track;
    model.length = track->length;
    model.count = (int)floor(model.length / sampleStep);
    model.segments.assign(model.count, nullptr);
    tTrackSeg *seg = track->seg->next;
    tTrackSeg *first = seg;
    do
    {
        int from = (int)ceil(seg->lgfromstart / sampleStep);
        int to = (int)ceil((seg->lgfromstart + seg->length) / sampleStep);
        for (int i = from; i < to && i < model.count; i++)
            model.segments[i] = seg;
        seg = seg->next;
    } while (seg != first);
    for (int i = 0; i < model.count; i++)
        if (!model.segments[i])
            model.segments[i] = first;

    const auto &frameData = data["frame"];
    tdble sx, sy;
    tTrkLocPos startPos;
    startPos.seg = first;
    startPos.type = TR_LPOS_MAIN;
    startPos.toStart = 0;
    startPos.toMiddle = 0;
    startPos.toRight = first->width / 2;
    startPos.toLeft = first->width / 2;
    RtTrackLocal2Global(&startPos, &sx, &sy, TR_TOMIDDLE);
    Frame frame = {frameData[0], frameData[1], frameData[2], frameData[3], sx, sy};

    tTrackSeg *hint = first;
    std::vector<Projected> points;
    const auto &lx = data["line_x"];
    const auto &lz = data["line_z"];
    points.reserve(lx.size());
    for (size_t i = 0; i < lx.size(); i++)
    {
        double wx, wy;
        toWorld(frame, lx[i], lz[i], &wx, &wy);
        points.push_back(project(&hint, wx, wy));
    }
    resample(points, model.rawLine, model.count);
    smooth(model.rawLine, 1);
    model.line = model.rawLine;
    const auto &ox = data["opening_x"];
    const auto &oz = data["opening_z"];
    std::vector<Projected> openingPoints;
    hint = first;
    for (size_t i = 0; i < ox.size(); i++)
    {
        double wx, wy;
        toWorld(frame, ox[i], oz[i], &wx, &wy);
        openingPoints.push_back(project(&hint, wx, wy));
    }
    model.openingRaw.clear();
    if (!openingPoints.empty())
    {
        resample(openingPoints, model.openingRaw, model.count);
        smooth(model.openingRaw, 1);
    }
    model.blend = 1.0;

    const auto &cx = data["centre_x"];
    const auto &cz = data["centre_z"];
    const auto &cw = data["centre_width"];
    const auto &el = data["edge_left"];
    const auto &er = data["edge_right"];
    const auto &kl = data["kerb_left"];
    const auto &kr = data["kerb_right"];
    int centreCount = (int)cx.size();
    std::vector<Projected> leftEdge, rightEdge, leftLine, rightLine;
    hint = first;
    for (int i = 0; i < centreCount; i++)
    {
        int a = (i + 1) % centreCount, b = (i - 1 + centreCount) % centreCount;
        double fx = cx[a] - cx[b], fz = cz[a] - cz[b];
        double size = hypot(fx, fz);
        fx /= size;
        fz /= size;
        double leftX = fz, leftZ = -fx;
        double left = el.empty() ? cw[i] / 2 : el[i];
        double right = er.empty() ? cw[i] / 2 : er[i];
        double wx, wy;
        toWorld(frame, cx[i] + leftX * (left - edgeMargin + kl[i] * kerbUse), cz[i] + leftZ * (left - edgeMargin + kl[i] * kerbUse), &wx, &wy);
        leftEdge.push_back(project(&hint, wx, wy));
        toWorld(frame, cx[i] - leftX * (right - edgeMargin + kr[i] * kerbUse), cz[i] - leftZ * (right - edgeMargin + kr[i] * kerbUse), &wx, &wy);
        rightEdge.push_back(project(&hint, wx, wy));
        toWorld(frame, cx[i] + leftX * left, cz[i] + leftZ * left, &wx, &wy);
        leftLine.push_back(project(&hint, wx, wy));
        toWorld(frame, cx[i] - leftX * right, cz[i] - leftZ * right, &wx, &wy);
        rightLine.push_back(project(&hint, wx, wy));
    }
    resample(leftEdge, model.leftBound, model.count);
    resample(rightEdge, model.rightBound, model.count);
    resample(leftLine, model.leftLimit, model.count);
    resample(rightLine, model.rightLimit, model.count);

    spreadGain(data["gain"], model.gain);
    spreadGain(data["opening_gain"], model.openingGain);

    std::vector<double> px(model.count), py(model.count);
    model.centreKappa.assign(model.count, 0.0);
    for (int i = 0; i < model.count; i++)
        globalPoint(i * sampleStep, 0.0, &px[i], &py[i]);
    for (int i = 0; i < model.count; i++)
    {
        int a = (i - 3 + model.count) % model.count, b = (i + 3) % model.count;
        model.centreKappa[i] = curvatureOf(px[a], py[a], px[i], py[i], px[b], py[b]);
    }

    model.garageDistances = data["garage_distances"];
    const auto &pitValues = data["pit"];
    model.pit = {pitValues[0], pitValues[1], pitValues[2], pitValues[3], pitValues[4], pitValues[5], pitValues[6], pitValues[7], pitValues[8], pitValues[9], pitValues[10], pitValues[11], pitValues[12], pitValues[13], pitValues[14], pitValues[15], pitValues[16], pitValues[17], pitValues[18], pitValues[1]};
    if (pitValues.size() > 19)
    {
        model.pit.limitStart = pitValues[19];
        model.pit.rampBefore = pitValues[20];
        model.pit.rampAfter = pitValues[21];
        model.pit.laneAfter = pitValues[22];
    }

    const auto &gridX = data["grid_x"];
    const auto &gridZ = data["grid_z"];
    const auto &gridHeading = data["grid_heading"];
    model.gridX.clear();
    model.gridY.clear();
    model.gridYaw.clear();
    for (size_t i = 0; i < gridX.size(); i++)
    {
        double wx, wy;
        toWorld(frame, gridX[i], gridZ[i], &wx, &wy);
        model.gridX.push_back(wx);
        model.gridY.push_back(wy);
        model.gridYaw.push_back(gridHeading[i] - frame.heading);
    }

    const auto &pitX = data["pit_x"];
    const auto &pitZ = data["pit_z"];
    std::vector<Projected> pitPoints;
    hint = first;
    for (size_t i = 0; i < pitX.size(); i++)
    {
        double wx, wy;
        toWorld(frame, pitX[i], pitZ[i], &wx, &wy);
        if (i == 0)
            hint = nearestSegment(wx, wy);
        pitPoints.push_back(project(&hint, wx, wy));
    }
    model.pitLateral.assign(model.line.begin(), model.line.end());
    std::vector<double> pitSum(model.count, 0.0), pitWeight(model.count, 0.0);
    for (const Projected &p : pitPoints)
    {
        int i = sampleIndex(p.s);
        pitSum[i] += p.l;
        pitWeight[i] += 1.0;
    }
    int previous = -1;
    for (size_t k = 0; k < pitPoints.size(); k++)
    {
        int i = sampleIndex(pitPoints[k].s);
        if (pitWeight[i] <= 0)
            continue;
        double value = pitSum[i] / pitWeight[i];
        model.pitLateral[i] = value;
        if (previous >= 0)
        {
            int gap = (i - previous + model.count) % model.count;
            if (gap > 1 && gap < 40)
                for (int g = 1; g < gap; g++)
                {
                    int m = (previous + g) % model.count;
                    double t = (double)g / gap;
                    model.pitLateral[m] = model.pitLateral[previous] + (value - model.pitLateral[previous]) * t;
                }
        }
        previous = i;
    }
    if (previous >= 0)
        for (int g = 1; g <= pitMergeSamples; g++)
        {
            int m = (previous + g) % model.count;
            model.pitLateral[m] = model.pitLateral[previous] + (model.line[m] - model.pitLateral[previous]) * ease((double)g / pitMergeSamples);
        }
    const std::vector<double> centre = model.pitLateral;
    for (int i = 0; i < model.count; i++)
    {
        double at = i * sampleStep;
        double garages = garageBays * model.pit.spacing;
        double along = wrap(at - model.pit.garageStart + fastLaneRamp) - fastLaneRamp;
        if (along >= garages + fastLaneRamp)
            continue;
        double beside = wrap(model.pit.garageStart + std::clamp(along, 0.0, garages));
        double offset = model.pit.side * model.pit.fastLane - pitShift(beside) - sampled(centre, beside);
        model.pitLateral[i] += offset * std::min(ease(1.0 + along / fastLaneRamp), ease(1.0 + (garages - along) / fastLaneRamp));
    }

    buildLanes();
    model.ready = true;
    return true;
}

void sdAiReset(int cars)
{
    drivers.assign(cars, Driver());
    forecasts.assign(cars, Forecast());
    energyPlans.assign(cars, EnergyPlan());
    forecastClock = -1;
    strickenUntil.assign(cars, -1);
    stricken.assign(cars, 0);
    humanPits.assign(cars, HumanPit());
    markTimes.clear();
    lastMarks.clear();
    dryShare = 1.0;
    wetLines = false;
    lineClock = -1.0;
}

void sdAiConfigure(int index, double pace, double racePace, double racecraft, int bay)
{
    Driver &driver = drivers[index];
    driver.pace = pace;
    driver.racePace = racePace;
    driver.racecraft = racecraft;
    driver.bay = bay;
}

void sdAiSetTask(int index, SdAiTask task)
{
    drivers[index].task = task;
}

SdAiTask sdAiTask(int index)
{
    return drivers[index].task;
}

void sdAiSetPaceScale(double scale)
{
    paceScale = scale;
}

void sdAiRequestPit(int index, int compound, double stopTime)
{
    Driver &driver = drivers[index];
    if (driver.pit != PIT_NONE)
        return;
    driver.pitPending = true;
    driver.autoRelease = true;
    driver.pitCompound = compound;
    driver.pitTime = stopTime;
    driver.pitDone = false;
    driver.driveThrough = false;
    driver.noService = false;
}

bool sdAiRequestPenalty(int index, bool driveThrough, double stopTime)
{
    Driver &driver = drivers[index];
    if (driver.pit != PIT_NONE)
        return false;
    if (driver.pitPending && !driver.noService)
    {
        driver.deferredPit = true;
        driver.deferredCompound = driver.pitCompound;
        driver.deferredTime = driver.pitTime;
    }
    driver.pitPending = false;
    sdAiRequestPit(index, sdTyresCompound(index), stopTime);
    driver.driveThrough = driveThrough;
    driver.noService = true;
    return true;
}

void sdAiExtendStop(int index, double seconds)
{
    Driver &driver = drivers[index];
    if (driver.pitPending && !driver.noService)
        driver.pitTime += seconds;
}

void sdAiSetSpeedCap(int index, double metresPerSecond)
{
    drivers[index].speedCap = metresPerSecond;
}

double sdAiLineSpeed(double distance)
{
    return model.ready ? sampled(model.race.speed[laneCentre], distance) : 60.0;
}

double sdAiPitEntry()
{
    return model.pit.entry;
}

double sdAiPitPath(double distance)
{
    return model.ready ? approachPath(distance) : 0.0;
}

double sdAiFastLane(double distance)
{
    return model.ready ? sampled(model.pitLateral, distance) : 0.0;
}

void sdAiResetRunning(int index)
{
    Driver &driver = drivers[index];
    driver.pit = PIT_NONE;
    driver.pitPending = false;
    driver.deferredPit = false;
    driver.driveThrough = false;
    driver.noService = false;
    driver.lane = 0;
    driver.laneTarget = 0;
    driver.steer = 0;
    driver.stuckClock = 0;
    driver.crawlClock = 0;
    driver.stuckTotal = 0;
    driver.reverseClock = 0;
    driver.rejoinClock = 0;
    driver.waits = -1;
    driver.beside = 0;
    driver.haltClock = 0;
    driver.wedgeClock = 0;
    driver.slide = 0;
    driver.passing = -1;
    driver.passSide = 0;
    driver.passOn = false;
}

void sdAiSetCaution(int index, double factor)
{
    drivers[index].caution = factor;
}

bool sdAiTrackEdges(double distance, double *left, double *right)
{
    if (!model.ready || model.leftLimit.empty())
        return false;
    *left = sampled(model.leftLimit, distance);
    *right = sampled(model.rightLimit, distance);
    return true;
}

double sdAiRacingLine(double distance)
{
    return model.ready ? sampled(model.line, distance) : 0.0;
}

void sdAiPitZone(double *from, double *to, double *limit)
{
    *from = model.pit.limitStart;
    *to = model.pit.wallEnd;
    *limit = model.pit.speedLimit / 3.6;
}

double sdAiCurvature(double distance)
{
    if (!model.ready)
        return 0;
    return sampled(model.centreKappa, distance);
}

bool sdAiInPitLane(int index)
{
    return drivers[index].pit != PIT_NONE;
}

bool sdAiPitPending(int index)
{
    return drivers[index].pitPending;
}

void sdAiSetBlueFlag(int index, bool on)
{
    drivers[index].blueFlag = on;
}

void sdAiSetReaction(int index, double seconds)
{
    drivers[index].reaction = seconds;
}

void sdAiSetLapNoise(int index, double factor)
{
    drivers[index].lapNoise = factor;
}

void sdAiToGarage(int index, int compound, double service)
{
    Driver &driver = drivers[index];
    driver.pitPending = true;
    driver.autoRelease = false;
    driver.pitCompound = compound;
    driver.pitTime = service;
    driver.pitDone = false;
}

void sdAiLeaveGarage(int index)
{
    Driver &driver = drivers[index];
    driver.pit = PIT_STOPPED;
    driver.pitClock = 0;
    driver.holdClock = 0;
    driver.serviced = true;
    driver.pitDone = false;
    driver.pitPending = false;
    driver.autoRelease = true;
    driver.push = 0;
}

void sdAiTakeOver(int index)
{
    Driver &driver = drivers[index];
    driver.task = AI_COOL_DOWN;
    driver.pit = PIT_NONE;
    driver.pitPending = false;
    driver.laneTarget = 0;
}

void sdAiResetAtBox(int index)
{
    Driver &driver = drivers[index];
    driver.pit = PIT_STOPPED;
    driver.pitClock = 1e9;
    driver.pitDone = false;
    driver.serviced = true;
    driver.pitPending = false;
    driver.autoRelease = false;
    driver.steer = 0;
    driver.lane = 0;
    driver.laneTarget = 0;
    driver.stuckClock = 0;
    driver.reverseClock = 0;
}

bool sdAiPitDone(int index)
{
    return drivers[index].pitDone;
}

bool sdAiGridPose(int slot, double *x, double *y, double *yaw)
{
    if (slot < 0 || slot >= (int)model.gridX.size())
        return false;
    *x = model.gridX[slot];
    *y = model.gridY[slot];
    *yaw = model.gridYaw[slot];
    return true;
}

void sdAiPitState(int index, double *out)
{
    if (index < 0 || index >= (int)drivers.size())
    {
        for (int k = 0; k < SD_PIT_STATE; k++)
            out[k] = 0;
        return;
    }
    const Driver &driver = drivers[index];
    out[0] = driver.pit;
    out[1] = driver.pitTime;
    out[2] = driver.pit == PIT_STOPPED ? driver.pitTime - driver.pitClock : 0;
    out[3] = stopBox(driver);
    out[4] = driver.noService ? 1 : 0;
    out[5] = driver.autoRelease ? 1 : 0;
    out[6] = driver.pitCompound;
}

void sdAiSetBox(int index, double distance)
{
    drivers[index].box = distance;
}

double sdAiSharedBox(int firstBay)
{
    return garageDistance(2 * (firstBay + 1));
}

bool sdAiHumanPitting(int index)
{
    return pitOf(index).phase != HUMAN_TRACK;
}

bool sideBlocked(tSituation *s, int index)
{
    tCarElt *me = s->cars[index];
    double mine = me->_trkPos.toMiddle;
    double box = boxLateralAt(stopBox(drivers[index]));
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i))
            continue;
        tCarElt *other = s->cars[i];
        double gap = fabs(delta(me->_distFromStartLine, other->_distFromStartLine));
        double side = 0.5 * (me->_dimension_y + other->_dimension_y) + passMoving;
        double lateral = other->_trkPos.toMiddle;
        bool between = lateral + side > std::min(mine, box) && lateral - side < std::max(mine, box) && fabs(lateral - mine) >= side;
        if (other->_speed_x > crawlSpeed && between && gap < 0.5 * (me->_dimension_x + other->_dimension_x) + longClearance)
            return true;
    }
    return false;
}

double sdAiHumanYield(int index)
{
    tSituation *s = ReInfo->s;
    const HumanPit &pit = pitOf(index);
    bool scripted = pit.phase == HUMAN_BOXING || pit.phase == HUMAN_RELEASE;
    if (!model.ready || (int)drivers.size() < s->_ncars || !human(index) || !scripted)
        return 1e9;
    tCarElt *me = s->cars[index];
    double cap = yieldCap(index, me, s);
    double mine = me->_trkPos.toMiddle;
    double box = pit.phase == HUMAN_BOXING ? boxLateralAt(stopBox(drivers[index])) : mine;
    double reach = 0.5 * me->_dimension_y + passMoving;
    double length = me->_dimension_x;
    for (int i = 0; i < s->_ncars; i++)
    {
        if (i == index || !activeCar(s, i) || ghostCar(i))
            continue;
        tCarElt *other = s->cars[i];
        double gap = delta(me->_distFromStartLine, other->_distFromStartLine);
        double lateral = other->_trkPos.toMiddle;
        double side = reach + 0.5 * other->_dimension_y;
        bool moving = other->_speed_x > crawlSpeed;
        bool inLine = fabs(lateral - mine) < side;
        bool inBand = moving && lateral + side > std::min(mine, box) && lateral - side < std::max(mine, box);
        double behind = pit.phase == HUMAN_RELEASE ? 0.0 : -0.5 * (length + other->_dimension_x);
        if (gap <= behind || gap > rejoinLook || !(inLine || inBand))
            continue;
        double room = gap - 0.5 * (length + other->_dimension_x) - longClearance;
        cap = std::min(cap, room > 0 ? sqrt(2.0 * stopDecel * room) + std::max(0.0, (double)other->_speed_x) : 0.0);
    }
    return cap;
}

bool sdAiBoxOf(int bay, double *distance, double *lateral)
{
    *distance = boxDistance(bay);
    *lateral = model.pit.side * model.pit.boxLateral - pitShift(*distance);
    return true;
}

double sdAiStuckTime(int index)
{
    return drivers[index].stuckTotal;
}

int sdAiBayOf(int index)
{
    return drivers[index].bay;
}

bool sdAiInPitLaneAt(const tCarElt *car)
{
    if (!model.ready)
        return false;
    if (sdEntryRoadSegment(car->_trkPos.seg))
        return true;
    double distance = car->_distFromStartLine;
    double toMiddle = car->_trkPos.toMiddle;
    const PitLayout &p = model.pit;
    if (!sdEntryRoadSpans(p.entry) && onArc(distance, p.entry - pitEntryGrace, p.wallStart))
    {
        if (wrap(p.wallStart - p.entry) <= longMouth)
            return p.side * toMiddle > 0 || p.side * (toMiddle + pitShift(distance)) > p.pitWall;
        double edge = p.side > 0 ? sampled(model.leftLimit, distance) : -sampled(model.rightLimit, distance);
        if (p.side * toMiddle > edge + mouthClear)
            return true;
    }
    return onArc(distance, sdEntryRoadSpans(p.entry) ? p.wallStart : p.entry, p.exit) && p.side * (toMiddle + pitShift(distance)) > p.pitWall;
}

void sdAiDrive(int index, tCarElt *car, tSituation *s)
{
    Driver &driver = drivers[index];
    double dt = s->deltaTime;
    followLineFor(sdRaceControlSinceSignal(s), s->currentTime);
    car->_clutchCmd = 0.0f;
    car->_lightCmd = 0;
    driver.gripClock -= dt;
    if (driver.gripClock <= 0)
    {
        driver.gripClock = 1.0;
        readGrip(index, driver, car);
        double fuelShare = (double)car->_fuel / std::max(1.0f, car->_tank);
        driver.weight = 1.0 - 0.09 * fuelShare;
    }
    updateWake(index, driver, car, dt);
    updateForecasts(s);
    double sinceSignal = sdRaceControlSinceSignal(s);
    if (sdRaceControlHolding(s) || sinceSignal < driver.reaction)
    {
        driver.haltClock = 0;
        hold(car);
        car->_accelCmd = sinceSignal > -launchRevs && sinceSignal < driver.reaction ? 0.7f : 0.0f;
        return;
    }
    if (driver.task == AI_PARKED || driver.task == AI_GARAGE)
    {
        hold(car);
        return;
    }
    double pos = car->_distFromStartLine;
    if (driver.pitPending && driver.pit == PIT_NONE && turnsIn(driver, car, pos))
    {
        driver.pitPending = false;
        driver.pit = PIT_APPROACH;
    }
    if (driver.pitPending && driver.pit == PIT_NONE && wrap(model.pit.entry - pos) < pitPendingDistance + 250.0)
        driver.laneTarget = 0;
    if (driver.pit == PIT_NONE && onArc(pos, model.pit.wallStart, model.pit.wallEnd) && behindPitWall(car))
    {
        bool stopping = driver.pitPending && onArc(pos, model.pit.wallStart, model.pit.wallStart + laneJoin);
        driver.pit = stopping ? PIT_LANE : PIT_EXIT;
        driver.pitPending = driver.pitPending && !stopping;
    }
    if (driver.pit != PIT_NONE)
    {
        driver.haltClock = 0;
        sdEnergySetMode(index, 0);
        drivePit(index, driver, car, s, dt);
        return;
    }
    updatePush(index, driver, car, s, dt);
    driver.planClock -= dt;
    if (driver.planClock <= 0)
    {
        driver.planClock = planPeriod;
        plan(index, driver, car, s);
    }
    updateEnergy(index, driver, car, driver.push);
    double v = std::max(0.0, (double)car->_speed_x);
    double usage = std::min(0.8, fabs(sampled(model.kappa, pos)) * v * v / lateralLimit(std::max(v, 1.0)));
    double rate = laneChangeRate * (1.0 - usage);
    double step = rate * dt;
    driver.lane += std::max(-step, std::min(step, driver.laneTarget - driver.lane));
    double passCap = 1e9;
    double wanted = passStricken(index, driver, car, s, laneLateralAt(pos + v * 0.05, driver.lane), dt, &passCap);
    double speedFactor = (driver.blueFlag ? yieldSpeed : 1.0) * driver.caution;
    bool held = false;
    double lateral = lateralSafety(index, car, s, holdLineUnderBraking(index, driver, car, s, wanted), &speedFactor, &held);
    if (driver.passOn && lateral != wanted)
    {
        driver.passLateral = lateral;
        driver.passGoal = lateral;
    }
    bool defends = driver.task == AI_RACE && !driver.blueFlag && driver.caution >= 1.0;
    if (defends && targetSpeedAt(driver, pos + v * 2.0, driver.lane) > slowCornerSpeed && holdsInside(index, car, s))
        speedFactor = std::max(speedFactor, insideLateBrake);
    double beyond = std::max((double)car->_trkPos.toMiddle - sampled(model.leftBound, pos), sampled(model.rightBound, pos) - (double)car->_trkPos.toMiddle);
    if (driver.task == AI_RACE && pos < firstLapDistance && sdRaceControlSinceSignal(s) < 60.0)
        speedFactor = std::min(speedFactor, firstLapCaution);
    if (beyond > 1.0)
    {
        double back = beyond > 3.0 ? 3.0 : beyond;
        lateral = car->_trkPos.toMiddle > 0 ? (double)car->_trkPos.toMiddle - back : (double)car->_trkPos.toMiddle + back;
        driver.lane = lateral - sampled(model.line, pos);
        driver.laneTarget = driver.lane;
    }
    bool halted = hypot(car->_speed_x, car->_speed_y) < crawlSpeed && driver.waits < 0 && driver.speedCap > crawlSpeed && sinceSignal > strickenGrace;
    driver.haltClock = halted ? driver.haltClock + dt : 0.0;
    driver.wedgeClock = halted ? driver.wedgeClock + dt : 0.0;
    driver.waits = -1;
    driver.stuckTotal = fabs(v) < 4.0 && sdRaceControlSinceSignal(s) > 1.0 ? driver.stuckTotal + dt : std::max(0.0, driver.stuckTotal - dt);
    if (recover(index, driver, car, s, dt, beyond))
        return;
    double upcomingDistance = pos + std::max(4.0, v * 0.25);
    double target = targetSpeedAt(driver, pos + v * 0.04, driver.lane) * speedFactor;
    double upcoming = targetSpeedAt(driver, upcomingDistance, driver.lane) * speedFactor;
    if (beyond > 1.5)
    {
        double offSpeed = offTrackSpeed * std::max(offTrackDamaged, driver.aero);
        target = std::min(target, offSpeed);
        upcoming = std::min(upcoming, offSpeed);
    }
    if (driver.task == AI_OUT_LAP)
    {
        double hurry = outLapHold(index, car, s);
        target *= hurry;
        upcoming *= hurry;
    }
    target = std::min(target, std::min(driver.speedCap, passCap));
    upcoming = std::min(upcoming, std::min(driver.speedCap, passCap));
    double safe = conflictSpeed(index, car, s, target);
    if (fabs(v) < 3.0 && sdRaceControlSinceSignal(s) > 2.0)
        driver.crawlClock += dt;
    else
        driver.crawlClock = 0;
    if (driver.crawlClock > crawlPatience)
        safe = std::max(safe, 7.0);
    target = std::min(target, safe);
    upcoming = std::min(upcoming, safe);
    double offset = lateral - laneLateralAt(pos, driver.lane);
    const auto path = [&](double at) { return clampLateral(at, held ? lateral : laneLateralAt(at, driver.lane) + offset); };
    driver.steer = steerFor(driver, car, lateral, path, dt);
    car->_steerCmd = (tdble)driver.steer;
    applyPedals(driver, car, target, upcoming, dt);
    car->_gearCmd = chooseGear(car);
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int sdAiPlayerLaneClear()
{
    return releaseClear(sdViewCar(), ReInfo->s) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int sdAiPlayerBoxTaken()
{
    return boxTaken(sdViewCar(), ReInfo->s, false) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int sdAiPlayerSideBlocked()
{
    tSituation *s = ReInfo->s;
    return model.ready && (int)drivers.size() >= s->_ncars && sideBlocked(s, sdViewCar()) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE double sdAiPlayerGrip()
{
    return wheelGrip(sdViewCar());
}

EMSCRIPTEN_KEEPALIVE void sdAiCarPit(int index, int phase, double serviceLeft)
{
    if (index < 0)
        return;
    HumanPit &pit = pitOf(index);
    if (phase == HUMAN_RELEASE && pit.phase != HUMAN_RELEASE && index < (int)drivers.size())
        drivers[index].turnStretch = stretchOf(wheelGrip(index));
    pit.phase = std::max((int)HUMAN_TRACK, std::min((int)HUMAN_LEAVING, phase));
    pit.left = std::max(0.0, serviceLeft);
}

EMSCRIPTEN_KEEPALIVE void sdAiPlayerPit(int phase, double serviceLeft)
{
    sdAiCarPit(sdViewCar(), phase, serviceLeft);
}

EMSCRIPTEN_KEEPALIVE void sdAiLine(int sample, double *out)
{
    out[0] = model.line[sample];
    out[1] = model.leftBound[sample];
    out[2] = model.rightBound[sample];
    out[3] = model.kappa[sample];
    out[4] = model.laneSpeed[laneCentre][sample];
    out[5] = model.pitLateral[sample];
}

EMSCRIPTEN_KEEPALIVE void sdAiFuel(int index, double litres)
{
    sdCarSetFuel(index, litres);
}

EMSCRIPTEN_KEEPALIVE void sdAiRebuild()
{
    buildLanes();
}

EMSCRIPTEN_KEEPALIVE void sdAiGainSet(int sample, double value)
{
    model.gain[sample] = value;
}

EMSCRIPTEN_KEEPALIVE int sdAiLineCount()
{
    return model.count;
}

}
