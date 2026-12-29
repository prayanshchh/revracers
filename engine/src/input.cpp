#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <vector>
#include <emscripten/emscripten.h>

#include <tgf.h>
#include <tgfclient.h>
#include <car.h>
#include <playerpref.h>

#include "game.h"
#include "ai.h"
#include "race-control.h"

static const double axisScale = 20000.0;
static const double frontSlipLimit = 8.0 * PI / 180.0;
static const double steerInTime = 0.3;
static const double steerOutTime = 0.15;
static const double steerMinStep = 0.05;
static const double steerTapTime = 0.12;
static const double steerHeldRate = 2.6;
static const double throttleRiseTime = 0.35;
static const double throttleFallTime = 0.06;
static const double brakeRiseTime = 0.1;
static const double brakeFallTime = 0.05;
static const double slipCapMinSpeed = 8.0;
static const double rearSlipLimit = 0.09;
static const double tractionCut = 30.0;
static const double tractionRecover = 1.5;
static const double tractionMinSpeed = 3.0;
static const double rearLockLimit = 0.05;
static const double blipGain = 6.0;
static const double blipMax = 0.5;
static const double wheelLockLimit = 0.17;
static const double absCut = 30.0;
static const double absRecover = 3.0;
static const double directSteerTime = 0.05;
static const double stickSteerTime = 0.06;
static const double wheelSteerTime = 0.02;
static const double analogThrottleTime = 0.08;
static const double steerHalfSpeed = 33.0;
static const double steerMinShare = 0.08;
static const double steerRateSpeed = 25.0;
static const double steerWheelbase = 3.5;
static const double steerSlipMargin = 1.5 * PI / 180.0;
static const double steerGripPower = 1.5;
static const double steerFullLockPower = 10.0;
static const double steerMinSpeed = 3.0;
static const double gripSpeeds[] = {16.7, 27.8, 41.7, 55.6, 69.4, 83.3};
static const double gripAccels[] = {2.2, 3.3, 3.6, 4.4, 5.5, 5.6};
static const int gripPoints = 6;
static const double trailBrakeSteer = 0.1;
static const double limiterGain = 0.5;
static const double limiterMargin = 0.3;
static const double limiterBrake = 0.15;
static const double launchWindow = 20.0;
static const double launchSpeed = 3.0;
static const double launchBrake = 0.05;
static const double launchThrottle = 0.02;
static const double reverseBrake = 0.5;
static const float msgColor[] = {0.0, 0.0, 1.0, 1.0};
static const tdble glanceRate = 3;

enum Button
{
    BUTTON_LEFT,
    BUTTON_RIGHT,
    BUTTON_UP,
    BUTTON_DOWN,
    BUTTON_GEAR_UP,
    BUTTON_GEAR_DOWN,
    BUTTONS
};

enum Control
{
    CONTROL_MODE,
    CONTROL_FUEL_MIX,
    CONTROL_OVERTAKE,
    CONTROL_STRAIGHT_ASSIST,
    CONTROL_STRAIGHT_ARMED,
    CONTROL_BRAKE_BIAS,
    CONTROL_DIFFERENTIAL,
    CONTROLS
};

struct CommandSpec
{
    const char *name;
    int type;
    int val;
    const char *minName;
    float min;
    float minVal;
    const char *maxName;
    float max;
    const char *sensName;
    float sens;
    const char *powName;
    float pow;
    const char *spdSensName;
    float spdSens;
    const char *deadZoneName;
    float deadZone;
};

static const CommandSpec commandSpecs[] = {
    {HM_ATT_UP_SHFT, GFCTRL_TYPE_JOY_BUT, 0, HM_ATT_UP_SHFT_MIN, 0.0, 0.0, HM_ATT_UP_SHFT_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_DN_SHFT, GFCTRL_TYPE_JOY_BUT, 1, HM_ATT_DN_SHFT_MIN, 0.0, 0.0, HM_ATT_DN_SHFT_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_ASR_CMD, GFCTRL_TYPE_JOY_BUT, 2, HM_ATT_ASR_MIN, 0.0, 0.0, HM_ATT_ASR_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_ABS_CMD, GFCTRL_TYPE_JOY_BUT, 3, HM_ATT_ABS_MIN, 0.0, 0.0, HM_ATT_ABS_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_R, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_GEAR_R_MIN, 0.0, 0.0, HM_ATT_GEAR_R_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_N, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_GEAR_N_MIN, 0.0, 0.0, HM_ATT_GEAR_N_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_1, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_2, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_3, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_4, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_5, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_GEAR_6, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_THROTTLE, GFCTRL_TYPE_JOY_AXIS, 1, HM_ATT_THROTTLE_MIN, 0.0, 0.0, HM_ATT_THROTTLE_MAX, 1.0, HM_ATT_THROTTLE_SENS, 1.0, HM_ATT_THROTTLE_POW, 2.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_BRAKE, GFCTRL_TYPE_JOY_AXIS, 1, HM_ATT_BRAKE_MIN, 0.0, 0.0, HM_ATT_BRAKE_MAX, 1.0, HM_ATT_BRAKE_SENS, 1.0, HM_ATT_BRAKE_POW, 2.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_LEFTSTEER, GFCTRL_TYPE_JOY_AXIS, 0, HM_ATT_LEFTSTEER_MIN, 0.0, 0.0, HM_ATT_LEFTSTEER_MAX, 1.0, HM_ATT_STEER_SENS, 2.0, HM_ATT_LEFTSTEER_POW, 1.0, HM_ATT_STEER_SPD, 0.0, HM_ATT_STEER_DEAD, 0.0},
    {HM_ATT_RIGHTSTEER, GFCTRL_TYPE_JOY_AXIS, 0, HM_ATT_RIGHTSTEER_MIN, 0.0, 0.0, HM_ATT_RIGHTSTEER_MAX, 1.0, HM_ATT_STEER_SENS, 2.0, HM_ATT_RIGHTSTEER_POW, 1.0, HM_ATT_STEER_SPD, 0.0, HM_ATT_STEER_DEAD, 0.0},
    {HM_ATT_LIGHT1_CMD, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_LIGHT1_MIN, 0.0, 0.0, HM_ATT_LIGHT1_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_CLUTCH, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_CLUTCH_MIN, 0.0, 0.0, HM_ATT_CLUTCH_MAX, 1.0, HM_ATT_CLUTCH_SENS, 1.0, HM_ATT_CLUTCH_POW, 2.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_SPDLIM_CMD, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_SPDLIM_MIN, 0.0, 0.0, HM_ATT_SPDLIM_MAX, 1.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_EBRAKE_CMD, GFCTRL_TYPE_JOY_BUT, 19, HM_ATT_EBRAKE_MIN, 0.0, 0.0, HM_ATT_EBRAKE_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_HBOX_X, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_HBOX_Y, GFCTRL_TYPE_NOT_AFFECTED, -1, NULL, 0.0, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_LEFTGLANCE, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_L_GLANCE_MIN, 0.0, 0.0, HM_ATT_L_GLANCE_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_RIGHTGLANCE, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_R_GLANCE_MIN, 0.0, 0.0, HM_ATT_R_GLANCE_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_DASHB_NEXT, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_DASHB_NEXT_MIN, 0.0, 0.0, HM_ATT_DASHB_NEXT_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_DASHB_PREV, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_DASHB_PREV_MIN, 0.0, 0.0, HM_ATT_DASHB_PREV_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_DASHB_INC, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_DASHB_INC_MIN, 0.0, 0.0, HM_ATT_DASHB_INC_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_DASHB_DEC, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_DASHB_DEC_MIN, 0.0, 0.0, HM_ATT_DASHB_DEC_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
    {HM_ATT_CAM_LOOKBACK, GFCTRL_TYPE_NOT_AFFECTED, -1, HM_ATT_CAM_LOOKBACK_MIN, 0.0, 0.0, HM_ATT_CAM_LOOKBACK_MAX, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0, NULL, 0.0},
};

static const int commandCount = sizeof(commandSpecs) / sizeof(commandSpecs[0]);

struct Command
{
    int type;
    int val;
    float min;
    float minVal;
    float max;
    float sens;
    float pow;
    float spdSens;
    float deadZone;
};

struct Input
{
    bool analog = false;
    double steer = 0, throttle = 0, brake = 0, clutch = 0;
    bool keys[BUTTONS] = {};
    bool steerDirect = false;
    int steerKind = SD_STEER_TILT;
    double speedLimit = 0;
    bool pitHold = false;
};

struct Driver
{
    Input in;
    bool assist = true;
    bool antiLock = false;
    bool fresh = false;
    bool launching = true;
    double steer = 0, throttle = 0, brake = 0, traction = 1.0, braking = 1.0;
    double steerHeld = 0;
    double clock = 0;
    int axisX = 640, axisY = 360;
    float axes[4] = {};
    bool centreAxes = false;
    bool held[BUTTONS] = {};
    int keyState[BUTTONS] = {};
    int edgeDn[BUTTONS] = {};
    int edgeUp[BUTTONS] = {};
    tdble lastKeyUpdate = -10.0;
    Command commands[commandCount] = {};
    int transmission = GEAR_MODE_AUTO;
    bool paramAbs = false, paramAsr = false, relButNeutral = false;
    bool seqShftAllowNeutral = false, seqShftAllowReverse = false, autoReverse = false;
    bool mouseControlUsed = false;
    int driveTrain = TRANS_RWD;
    bool autoClutch = true, manual = false, autoReverseEngaged = false, useESP = false;
    tdble shiftThld[MAX_GEARS + 1] = {};
    float clutchTime = 0, maxClutchTime = 0;
    float prevLeftSteer = 0, prevRightSteer = 0;
    float paccel = 0, pbrake = 0;
    float brakeRep = 0.5f, brakeCorr = 0.03f;
    float brakeFront = 1.0f, brakeRear = 1.0f, brakeLeft = 1.0f, brakeRight = 1.0f;
    int lastPitStopLap = 0;
};

template <class Visit>
static void visitFields(Driver &d, Visit visit)
{
    visit(d.in.analog);
    visit(d.in.steer);
    visit(d.in.throttle);
    visit(d.in.brake);
    visit(d.in.clutch);
    visit(d.in.keys);
    visit(d.in.steerDirect);
    visit(d.in.steerKind);
    visit(d.in.speedLimit);
    visit(d.in.pitHold);
    visit(d.assist);
    visit(d.antiLock);
    visit(d.fresh);
    visit(d.launching);
    visit(d.steer);
    visit(d.steerHeld);
    visit(d.throttle);
    visit(d.brake);
    visit(d.traction);
    visit(d.braking);
    visit(d.clock);
    visit(d.axisX);
    visit(d.axisY);
    visit(d.axes);
    visit(d.centreAxes);
    visit(d.held);
    visit(d.keyState);
    visit(d.edgeDn);
    visit(d.edgeUp);
    visit(d.lastKeyUpdate);
    visit(d.commands);
    visit(d.transmission);
    visit(d.paramAbs);
    visit(d.paramAsr);
    visit(d.relButNeutral);
    visit(d.seqShftAllowNeutral);
    visit(d.seqShftAllowReverse);
    visit(d.autoReverse);
    visit(d.mouseControlUsed);
    visit(d.driveTrain);
    visit(d.autoClutch);
    visit(d.manual);
    visit(d.autoReverseEngaged);
    visit(d.useESP);
    visit(d.shiftThld);
    visit(d.clutchTime);
    visit(d.maxClutchTime);
    visit(d.prevLeftSteer);
    visit(d.prevRightSteer);
    visit(d.paccel);
    visit(d.pbrake);
    visit(d.brakeRep);
    visit(d.brakeCorr);
    visit(d.brakeFront);
    visit(d.brakeRear);
    visit(d.brakeLeft);
    visit(d.brakeRight);
    visit(d.lastPitStopLap);
}

static std::vector<Driver> drivers;
static bool keysLive = false;

static Driver &driverOf(int index)
{
    if ((int)drivers.size() <= index)
        drivers.resize(index + 1);
    return drivers[index];
}

static Driver &viewed()
{
    return driverOf(sdViewCar());
}

static double approach(double value, double target, double rate, double dt)
{
    if (value < target)
        return std::min(target, value + rate * dt);
    return std::max(target, value - rate * dt);
}

static double frontAxleAngle(tCarElt *car)
{
    double xf = (car->priv.wheel[FRNT_RGT].relPos.x + car->priv.wheel[FRNT_LFT].relPos.x) / 2.0;
    double vx = std::max(1.0, (double)fabs(car->_speed_x));
    return atan2(car->_speed_y + car->_yaw_rate * xf, vx);
}

static double speedShare(tCarElt *car)
{
    double ratio = fabs(car->_speed_x) / steerHalfSpeed;
    return std::max(steerMinShare, 1.0 / (1.0 + ratio * ratio));
}

static double steerSlowdown(tCarElt *car)
{
    return 1.0 + fabs(car->_speed_x) / steerRateSpeed;
}

static double gripAt(double speed)
{
    if (speed <= gripSpeeds[0])
        return gripAccels[0];
    for (int i = 1; i < gripPoints; i++)
    {
        if (speed <= gripSpeeds[i])
        {
            double t = (speed - gripSpeeds[i - 1]) / (gripSpeeds[i] - gripSpeeds[i - 1]);
            return gripAccels[i - 1] + (gripAccels[i] - gripAccels[i - 1]) * t;
        }
    }
    return gripAccels[gripPoints - 1];
}

static double gripSteerShare(tCarElt *car)
{
    double speed = std::max(steerMinSpeed, (double)fabs(car->_speed_x));
    double angle = atan(steerWheelbase * gripAt(speed) * G / (speed * speed)) + steerSlipMargin;
    return std::min(1.0, angle / car->_steerLock);
}

static double steerCurve(tCarElt *car, double input)
{
    double amount = fabs(input);
    double share = gripSteerShare(car);
    return share * pow(amount, steerGripPower) + (1.0 - share) * pow(amount, steerFullLockPower);
}

static double steerLimit(tCarElt *car, int dir)
{
    double lock = car->_steerLock;
    double share = speedShare(car);
    if (fabs(car->_speed_x) < slipCapMinSpeed)
        return dir * share;
    double angle = frontAxleAngle(car) + dir * frontSlipLimit;
    double limit = std::max(-1.0, std::min(1.0, angle / lock));
    return dir > 0 ? std::min(limit, share) : std::max(limit, -share);
}

static int keyDirection(const Driver &d)
{
    return (d.in.keys[BUTTON_LEFT] ? 1 : 0) - (d.in.keys[BUTTON_RIGHT] ? 1 : 0);
}

static double keyRate(Driver &d, int dir, double dt)
{
    if (dir == 0)
    {
        d.steerHeld = 0;
        return steerHeldRate;
    }
    d.steerHeld = dir * (std::max(0.0, dir * d.steerHeld) + dt);
    return 1.0 + (steerHeldRate - 1.0) * std::min(1.0, fabs(d.steerHeld) / steerTapTime);
}

static void followKeys(Driver &d, tCarElt *car, double dt)
{
    bool up = d.in.keys[BUTTON_UP], down = d.in.keys[BUTTON_DOWN];
    int dir = keyDirection(d);
    double target = dir == 0 ? 0.0 : steerLimit(car, dir);
    bool turningIn = fabs(target) > fabs(d.steer) && target * d.steer >= 0;
    double span = std::max({steerMinStep, fabs(target), turningIn ? 0.0 : fabs(d.steer)});
    d.steer = approach(d.steer, target, keyRate(d, dir, dt) * span / ((turningIn ? steerInTime : steerOutTime) * steerSlowdown(car)), dt);
    d.throttle = approach(d.throttle, up && !down ? 1.0 : 0.0, 1.0 / (up && !down ? throttleRiseTime : throttleFallTime), dt);
    d.brake = approach(d.brake, down ? 1.0 : 0.0, 1.0 / (down ? brakeRiseTime : brakeFallTime), dt);
}

static void followAnalog(Driver &d, tCarElt *car, double dt)
{
    double analogSteer = d.in.steer;
    int dir = analogSteer >= 0 ? 1 : -1;
    if (d.in.steerDirect)
        d.steer = approach(d.steer, analogSteer, std::max(steerMinStep, fabs(analogSteer - d.steer)) / (directSteerTime * steerSlowdown(car)), dt);
    else if (d.in.steerKind == SD_STEER_WHEEL)
        d.steer += (analogSteer - d.steer) * (1.0 - exp(-dt / wheelSteerTime));
    else if (d.in.steerKind == SD_STEER_STICK)
    {
        double target = analogSteer == 0 ? 0.0 : fabs(analogSteer) * steerLimit(car, dir);
        d.steer = approach(d.steer, target, std::max(steerMinStep, fabs(target - d.steer)) / (stickSteerTime * steerSlowdown(car)), dt);
    }
    else
        d.steer = dir * steerCurve(car, analogSteer);
    d.throttle = approach(d.throttle, d.in.throttle, 1.0 / analogThrottleTime, dt);
    d.brake = d.in.brake;
}

static double longSlip(tCarElt *car, int i)
{
    return car->_wheelSlipAccel(i) / std::max(1.0, (double)fabs(car->_speed_x));
}

static double latSlip(tCarElt *car, int i)
{
    return car->_wheelSlipSide(i) / std::max(1.0, (double)fabs(car->_speed_x));
}

static double rearSlip(tCarElt *car, double sign)
{
    double slip = 0;
    for (int i = REAR_RGT; i <= REAR_LFT; i++)
        if (!sdTyreFlat(car->index, i))
            slip = std::max(slip, hypot(std::max(0.0, sign * longSlip(car, i)), latSlip(car, i)));
    return slip;
}

static double engineBrakeBlip(tCarElt *car)
{
    if (fabs(car->_speed_x) < tractionMinSpeed)
        return 0;
    double lock = std::max(longSlip(car, REAR_RGT), longSlip(car, REAR_LFT));
    return std::min(blipMax, std::max(0.0, (lock - rearLockLimit) * blipGain));
}

static double limiter(double value, double excess, double limit, double cut, double recover, double dt)
{
    if (excess > 0)
        return std::max(0.0, value - cut * excess * dt / limit);
    return std::min(1.0, value + recover * dt);
}

static void updateTraction(Driver &d, tCarElt *car, double dt)
{
    double excess = fabs(car->_speed_x) > tractionMinSpeed ? rearSlip(car, -1.0) - rearSlipLimit : -1.0;
    d.traction = limiter(d.traction, excess, rearSlipLimit, tractionCut, tractionRecover, dt);
}

static void updateBraking(Driver &d, tCarElt *car, double dt)
{
    double excess = -1.0;
    if (fabs(car->_speed_x) > tractionMinSpeed)
    {
        excess = rearSlip(car, 1.0) - wheelLockLimit;
        for (int i = FRNT_RGT; i <= FRNT_LFT; i++)
            if (!sdTyreFlat(car->index, i))
                excess = std::max(excess, longSlip(car, i) - wheelLockLimit);
    }
    bool turning = d.in.analog ? fabs(d.in.steer) > trailBrakeSteer : d.in.keys[BUTTON_LEFT] || d.in.keys[BUTTON_RIGHT];
    d.braking = d.antiLock || turning ? limiter(d.braking, excess, wheelLockLimit, absCut, absRecover, dt) : 1.0;
}

static void applySpeedLimit(Driver &d, tCarElt *car)
{
    if (d.in.speedLimit <= 0)
        return;
    double speed = fabs(car->_speed_x);
    double room = std::min(d.in.speedLimit, sdAiHumanYield(car->index)) - speed;
    d.throttle = std::min(d.throttle, std::max(0.0, std::min(1.0, room * limiterGain)));
    if (room < -limiterMargin)
        d.brake = std::max(d.brake, std::min(1.0, -room * limiterBrake));
}

static void assistUpdate(Driver &d, tCarElt *car, double dt)
{
    if (!d.assist)
        return;
    if (d.in.analog)
        followAnalog(d, car, dt);
    else
        followKeys(d, car, dt);
    updateTraction(d, car, dt);
    d.throttle = std::min(d.throttle, d.traction);
    applySpeedLimit(d, car);
    if (d.in.pitHold)
        d.steer = d.throttle = d.brake = 0;
    double accel = std::max(d.throttle, engineBrakeBlip(car));
    updateBraking(d, car, dt);
    int sw, sh, vw, vh;
    GfScrGetSize(&sw, &sh, &vw, &vh);
    double pedal = std::min(d.brake, d.braking);
    double y = pedal > 0 ? -pedal : accel;
    d.axisX = (int)lround(sw / 2 + d.steer * -axisScale);
    d.axisY = (int)lround(sh / 2 + y * axisScale);
}

static void launch(Driver &d, tCarElt *car, tSituation *s)
{
    if (!d.assist)
        return;
    double since = sdRaceControlSinceSignal(s);
    double wanted = d.in.analog ? d.in.throttle : d.throttle;
    double held = d.in.analog ? d.in.brake : d.brake;
    bool reversing = held >= reverseBrake && wanted < launchThrottle;
    if (since > launchWindow || (since > 0 && (fabs(car->_speed_x) > launchSpeed || reversing)))
        d.launching = false;
    if (!d.launching)
        return;
    if (held < launchBrake && wanted >= launchThrottle)
        return;
    car->_clutchCmd = 1.0f;
    car->_accelCmd = (tdble)wanted;
    car->_brakeCmd = (tdble)std::max(held, launchBrake);
    car->_gearCmd = 1;
}

static void applyHold(const Driver &d, tCarElt *car)
{
    if (!d.in.pitHold)
        return;
    car->_brakeCmd = 1.0f;
    car->_accelCmd = 0.0f;
    car->_gearCmd = 1;
}

static int arrowOf(int key)
{
    if (key == GFUIK_LEFT)
        return BUTTON_LEFT;
    if (key == GFUIK_RIGHT)
        return BUTTON_RIGHT;
    if (key == GFUIK_UP)
        return BUTTON_UP;
    if (key == GFUIK_DOWN)
        return BUTTON_DOWN;
    return -1;
}

static int buttonOf(int command, int code)
{
    if (command == CMD_UP_SHFT)
        return BUTTON_GEAR_UP;
    if (command == CMD_DN_SHFT)
        return BUTTON_GEAR_DOWN;
    return arrowOf(code);
}

static int keyLevel(const Driver &d, int command)
{
    const Command &cmd = d.commands[command];
    if (cmd.type != GFCTRL_TYPE_KEYBOARD)
        return 0;
    int button = buttonOf(command, cmd.val);
    return button < 0 ? 0 : d.keyState[button];
}

static void updateKeys(Driver &d)
{
    for (int b = 0; b < BUTTONS; b++)
    {
        int read = d.held[b] ? GFUI_KEY_DOWN : GFUI_KEY_UP;
        if (read == GFUI_KEY_DOWN)
            d.edgeDn[b] = d.keyState[b] == GFUI_KEY_UP ? 1 : 0;
        else
            d.edgeUp[b] = d.keyState[b] == GFUI_KEY_DOWN ? 1 : 0;
        d.keyState[b] = read;
    }
}

static void readAxes(Driver &d, int sw, int sh)
{
    float move = (float)(sw / 2 - d.axisX);
    d.axes[0] = move < 0 ? 0 : move;
    d.axes[1] = move < 0 ? -move : 0;
    move = (float)(sh / 2 - d.axisY);
    d.axes[2] = move < 0 ? -move : 0;
    d.axes[3] = move < 0 ? 0 : move;
}

static float axisOf(const Driver &d, const Command &cmd)
{
    return cmd.val >= 0 && cmd.val < 4 ? d.axes[cmd.val] : 0;
}

static bool rawWheel(const Driver &d)
{
    return !d.assist && d.in.analog && !d.in.steerDirect && d.in.steerKind == SD_STEER_WHEEL;
}

static tdble steerFrom(Driver &d, tCarElt *car, tSituation *s, int command, float &prev, bool left)
{
    const Command &cmd = d.commands[command];
    tdble ax0;
    tdble steer;
    tdble sensFrac, speedFrac;
    if (rawWheel(d))
        return (tdble)(left ? std::max(0.0, d.in.steer) : std::min(0.0, d.in.steer));
    switch (cmd.type)
    {
    case GFCTRL_TYPE_MOUSE_AXIS:
        ax0 = axisOf(d, cmd) - cmd.deadZone;
        if (ax0 > cmd.max)
            ax0 = cmd.max;
        else if (ax0 < cmd.min)
            ax0 = cmd.min;
        ax0 = ax0 * cmd.pow;
        steer = pow(fabs(ax0), 1.0f / cmd.sens) / (1.0f + cmd.spdSens * car->_speed_xy / 1000.0);
        return left ? steer : -steer;
    case GFCTRL_TYPE_KEYBOARD:
    case GFCTRL_TYPE_JOY_BUT:
    case GFCTRL_TYPE_MOUSE_BUT:
        ax0 = keyLevel(d, command);
        ax0 = 2 * ax0 - 1;
        sensFrac = 1.0 + (3.5 - 1.5 * ax0) * cmd.sens;
        speedFrac = 1.0 + car->_speed_x * car->_speed_x * cmd.spdSens / 300.0;
        if (left)
        {
            steer = prev + s->deltaTime * ax0 * sensFrac / speedFrac;
            if (steer > 1.0)
                steer = 1.0;
            else if (steer < 0.0)
                steer = 0.0;
        }
        else
        {
            steer = prev - s->deltaTime * ax0 * sensFrac / speedFrac;
            if (steer < -1.0)
                steer = -1.0;
            else if (steer > 0.0)
                steer = 0.0;
        }
        prev = steer;
        return steer;
    default:
        return 0;
    }
}

static tdble pedalFrom(const Driver &d, tCarElt *car, int command)
{
    const Command &cmd = d.commands[command];
    tdble ax0;
    if (rawWheel(d) && command == CMD_THROTTLE)
        return (tdble)d.in.throttle;
    if (rawWheel(d) && command == CMD_BRAKE)
        return (tdble)d.in.brake;
    switch (cmd.type)
    {
    case GFCTRL_TYPE_MOUSE_AXIS:
        ax0 = axisOf(d, cmd) - cmd.deadZone;
        if (ax0 > cmd.max)
            ax0 = cmd.max;
        else if (ax0 < cmd.min)
            ax0 = cmd.min;
        ax0 = ax0 * cmd.pow;
        return pow(fabs(ax0), 1.0f / cmd.sens) / (1.0 + cmd.spdSens * car->_speed_x / 1000.0);
    case GFCTRL_TYPE_KEYBOARD:
        return keyLevel(d, command);
    default:
        return 0;
    }
}

static bool onOff(int type)
{
    return type == GFCTRL_TYPE_JOY_BUT || type == GFCTRL_TYPE_MOUSE_BUT || type == GFCTRL_TYPE_KEYBOARD;
}

static void glance(tCarElt *car, tSituation *s)
{
    tdble newGlance = car->_glance;
    car->_oldglance = 0;
    if (newGlance > 0)
    {
        newGlance = newGlance - glanceRate * s->deltaTime;
        if (newGlance < 0)
            newGlance = 0;
    }
    if (newGlance < 0)
    {
        newGlance = newGlance + glanceRate * s->deltaTime;
        if (newGlance > 0)
            newGlance = 0;
    }
    if (newGlance > 1)
        newGlance = 1;
    if (newGlance < -1)
        newGlance = -1;
    if (newGlance != 0)
    {
        if (newGlance != car->_oldglance)
        {
            car->_oldglance = car->_glance;
            car->_glance = newGlance;
        }
    }
    else
    {
        car->_oldglance = 0;
        car->_glance = 0;
    }
    car->_lookback = false;
}

static void antiLockBrakes(tCarElt *car)
{
    if (fabs(car->_speed_x) > 10.0 && car->_brakeCmd > 0.0)
    {
        tdble brake1 = car->_brakeCmd, brake2 = car->_brakeCmd, brake3 = car->_brakeCmd;
        tdble skidAng = atan2(car->_speed_Y, car->_speed_X) - car->_yaw;
        NORM_PI_PI(skidAng);
        if (car->_speed_x > 5 && fabs(skidAng) > 0.2)
            brake1 = MIN(car->_brakeCmd, 0.10 + 0.70 * cos(skidAng));
        const tdble abs_slip = 1.0;
        const tdble abs_range = 9.0;
        tdble slip = 0;
        for (int i = 0; i < 4; i++)
            slip = MAX(slip, car->_speed_x - (car->_wheelSpinVel(i) * car->_wheelRadius(i)));
        if (slip > abs_slip)
            brake3 = MAX(MIN(0.35, car->_brakeCmd), car->_brakeCmd - MIN(car->_brakeCmd * 0.8, (slip - abs_slip) / abs_range));
        car->_brakeCmd = MIN(brake1, MIN(brake2, brake3));
    }
}

static void tractionControl(const Driver &d, tCarElt *car)
{
    tdble origaccel = car->_accelCmd;
    tdble drivespeed = 0.0;
    switch (d.driveTrain)
    {
    case TRANS_4WD:
        drivespeed = ((car->_wheelSpinVel(FRNT_RGT) + car->_wheelSpinVel(FRNT_LFT)) * car->_wheelRadius(FRNT_LFT) + (car->_wheelSpinVel(REAR_RGT) + car->_wheelSpinVel(REAR_LFT)) * car->_wheelRadius(REAR_LFT)) / 4.0;
        break;
    case TRANS_FWD:
        drivespeed = (car->_wheelSpinVel(FRNT_RGT) + car->_wheelSpinVel(FRNT_LFT)) * car->_wheelRadius(FRNT_LFT) / 2.0;
        break;
    case TRANS_RWD:
    {
        tdble friction = MIN(car->_wheelSeg(REAR_RGT)->surface->kFriction, car->_wheelSeg(REAR_LFT)->surface->kFriction) - 0.2;
        if (friction < 1.0)
            friction *= MAX(0.6, friction);
        bool steer_correct = (fabs(car->_yaw_rate) > fabs(car->_steerCmd * MAX(4.0, car->_speed_x / 12.0) * friction) || (car->_yaw_rate < 0.0 && car->_steerCmd > 0.0) || (car->_yaw_rate > 0.0 && car->_steerCmd < 0.0));
        tdble steer_diff = fabs(car->_yaw_rate - car->_steerCmd);
        tdble slipf = (steer_correct ? 8 * friction : 15 * friction);
        drivespeed = (((car->_wheelSpinVel(REAR_RGT) + car->_wheelSpinVel(REAR_LFT)) - (20 * friction)) * car->_wheelRadius(REAR_LFT) + (steer_correct ? (steer_diff * fabs(car->_yaw_rate) * (8 / friction)) : 0.0) + MAX(0.0, (-(car->_wheelSlipAccel(REAR_RGT)) - friction)) + MAX(0.0, (-(car->_wheelSlipAccel(REAR_LFT)) - friction)) + fabs(car->_wheelSlipSide(REAR_RGT) * MAX(4, 80 - fabs(car->_speed_x)) / slipf) + fabs(car->_wheelSlipSide(REAR_LFT) * MAX(4, 80 - fabs(car->_speed_x)) / slipf)) / 2.0;
        break;
    }
    }
    tdble slip = drivespeed - fabs(car->_speed_x);
    if (slip > 2.5)
        car->_accelCmd = MIN(car->_accelCmd, origaccel - MIN(origaccel - 0.2, ((slip - 2.5) / 20.0)));
}

static void commonDrive(Driver &d, tCarElt *car, tSituation *s)
{
    keysLive = true;
    int sw, sh, vw, vh;
    GfScrGetSize(&sw, &sh, &vw, &vh);
    if (d.centreAxes)
    {
        d.axisX = sw / 2;
        d.axisY = sh / 2;
        d.centreAxes = false;
    }
    int oldgear = car->_gearCmd;
    memset(&(car->ctrl), 0, sizeof(tCarCtrl));
    car->_gearCmd = oldgear;
    car->_lightCmd = 0;
    if (car->_laps != d.lastPitStopLap)
        car->_raceCmd = RM_CMD_PIT_ASKED;
    if (d.lastKeyUpdate != s->currentTime)
    {
        updateKeys(d);
        readAxes(d, sw, sh);
        d.lastKeyUpdate = s->currentTime;
    }
    snprintf(car->_msgCmd[0], sizeof(car->_msgCmd[0]), "%s %s", (d.paramAbs ? "ABS" : ""), (d.paramAsr ? "TCS" : ""));
    memcpy(car->_msgColorCmd, msgColor, sizeof(car->_msgColorCmd));
    snprintf(car->_msgCmd[1], sizeof(car->_msgCmd[1]), "Speed Limiter %s", "Off");

    tdble leftSteer = steerFrom(d, car, s, CMD_LEFTSTEER, d.prevLeftSteer, true);
    tdble rightSteer = steerFrom(d, car, s, CMD_RIGHTSTEER, d.prevRightSteer, false);
    car->_steerCmd = leftSteer + rightSteer;
    glance(car, s);

    car->_brakeCmd = pedalFrom(d, car, CMD_BRAKE);
    car->_clutchCmd = pedalFrom(d, car, CMD_CLUTCH);
    if (d.in.clutch > 0)
        car->_clutchCmd = (tdble)d.in.clutch;
    if (car->_clutchCmd != 0.0f)
        d.autoClutch = false;
    car->_ebrakeCmd = 0;
    car->_accelCmd = pedalFrom(d, car, CMD_THROTTLE);
    if (d.commands[CMD_THROTTLE].type == GFCTRL_TYPE_MOUSE_AXIS && isnan(car->_accelCmd))
        car->_accelCmd = 0;

    if (onOff(d.commands[CMD_BRAKE].type))
    {
        if (s->currentTime > 1.0)
        {
            const tdble inc_rate = 0.2f;
            tdble d_brake = car->_brakeCmd - d.pbrake;
            if (fabs(d_brake) > inc_rate && car->_brakeCmd > d.pbrake)
                car->_brakeCmd = MIN(car->_brakeCmd, d.pbrake + inc_rate * d_brake / fabs(d_brake));
        }
        d.pbrake = car->_brakeCmd;
    }
    if (onOff(d.commands[CMD_THROTTLE].type))
    {
        if (s->currentTime > 1.0)
        {
            const tdble inc_rate = 0.2f;
            tdble d_accel = car->_accelCmd - d.paccel;
            if (fabs(d_accel) > inc_rate && car->_accelCmd > d.paccel)
                car->_accelCmd = MIN(car->_accelCmd, d.paccel + inc_rate * d_accel / fabs(d_accel));
        }
    }

    if (d.clutchTime > 0.0f)
        d.clutchTime -= s->deltaTime;
    if (d.clutchTime > 0.0f && d.autoClutch && car->_gear > 1 && car->_speed_xy > 10)
    {
        double rpm = 1.1 * car->_speed_xy * car->_gearRatio[car->_gear + car->_gearOffset] / car->_wheelRadius(2);
        car->_accelCmd += (rpm - car->_enginerpm) * 4 / car->_enginerpmRedLine;
        car->_accelCmd = MIN(car->_accelCmd, 1.0);
        car->_accelCmd = MAX(car->_accelCmd, 0.0);
    }
    d.paccel = car->_accelCmd;

    if (d.autoReverseEngaged)
    {
        tdble brake = car->_brakeCmd;
        car->_brakeCmd = car->_accelCmd;
        car->_accelCmd = brake;
    }
    if (d.paramAbs)
        antiLockBrakes(car);
    if (d.paramAsr)
        tractionControl(d, car);
}

static tdble autoClutch(Driver &d, int gear, int newGear, tCarElt *car)
{
    tdble ret = 0.0f;
    if (newGear != 0 && newGear < car->_gearNb)
    {
        if (newGear != gear)
            d.clutchTime = d.maxClutchTime;
        if (gear == 1 && car->_speed_xy < 10 && d.clutchTime > 0)
            d.clutchTime = d.maxClutchTime / 2;
        ret = d.clutchTime / d.maxClutchTime;
    }
    return ret;
}

static void commonBrake(Driver &d, tCarElt *car)
{
    if (car->_brakeCmd <= 0.0)
        return;
    if (!d.useESP)
    {
        car->ctrl.singleWheelBrakeMode = 0;
        return;
    }
    float DriftAngle = atan2(car->_speed_Y, car->_speed_X) - car->_yaw;
    FLOAT_NORM_PI_PI(DriftAngle);
    if (DriftAngle > 4.0 / 180.0 * PI)
    {
        d.brakeLeft = 1.0f + 0.3f;
        d.brakeRight = 1.0f - 0.3f;
        d.brakeFront = 1.0f + d.brakeCorr;
        d.brakeRear = 1.0f - d.brakeCorr;
    }
    else if (DriftAngle > 2.0 / 180.0 * PI)
    {
        d.brakeLeft = 1.0f + 0.3f;
        d.brakeRight = 1.0f - 0.3f;
        d.brakeFront = 1.0f;
        d.brakeRear = 1.0f;
    }
    else if (DriftAngle < -4.0 / 180.0 * PI)
    {
        d.brakeRight = 1.0f + 0.3f;
        d.brakeLeft = 1.0f - 0.3f;
        d.brakeFront = 1.0f + d.brakeCorr;
        d.brakeRear = 1.0f - d.brakeCorr;
    }
    else if (DriftAngle < -2.0 / 180.0 * PI)
    {
        d.brakeRight = 1.0f + 0.3f;
        d.brakeLeft = 1.0f - 0.3f;
        d.brakeFront = 1.0f;
        d.brakeRear = 1.0f;
    }
    else
    {
        d.brakeRight = 1.0f;
        d.brakeLeft = 1.0f;
        d.brakeFront = 1.0f;
        d.brakeRear = 1.0f;
    }
    car->ctrl.singleWheelBrakeMode = 1;
    car->ctrl.brakeFrontRightCmd = (float)(car->_brakeCmd * d.brakeRep * d.brakeRight * d.brakeFront);
    car->ctrl.brakeFrontLeftCmd = (float)(car->_brakeCmd * d.brakeRep * d.brakeLeft * d.brakeFront);
    car->ctrl.brakeRearRightCmd = (float)(car->_brakeCmd * (1 - d.brakeRep) * d.brakeRight * d.brakeRear);
    car->ctrl.brakeRearLeftCmd = (float)(car->_brakeCmd * (1 - d.brakeRep) * d.brakeLeft * d.brakeRear);
}

static void driveAuto(Driver &d, tCarElt *car)
{
    int gear = car->_gear;
    gear += car->_gearOffset;
    if (!d.autoReverse)
    {
        if (d.edgeUp[BUTTON_GEAR_UP])
        {
            d.manual = car->_gear != 0;
            if (!d.seqShftAllowNeutral && car->_gear == -1)
            {
                d.manual = false;
                car->_gearCmd = 1;
            }
            else
                car->_gearCmd++;
        }
        if (d.edgeUp[BUTTON_GEAR_DOWN])
        {
            if (car->_gear > 1)
            {
                car->_gearCmd--;
                d.manual = true;
            }
            else if (d.seqShftAllowNeutral && car->_gear == 1)
            {
                car->_gearCmd = 0;
                d.manual = true;
            }
            else if (d.seqShftAllowReverse && car->_gear < 2)
            {
                car->_gearCmd = -1;
                d.manual = true;
            }
        }
    }
    if (!d.manual && !d.autoReverseEngaged)
    {
        if (car->_speed_x > d.shiftThld[gear])
            car->_gearCmd++;
        else if ((car->_gearCmd > 1) && (car->_speed_x < d.shiftThld[gear - 1] * sdDownshiftShare / sdUpshiftShare))
            car->_gearCmd--;
        if (car->_gearCmd <= 0)
            car->_gearCmd++;
    }
    if (d.autoReverse)
    {
        if (!d.autoReverseEngaged)
        {
            if ((car->_brakeCmd > car->_accelCmd) && (car->_speed_xy < 1.0))
            {
                d.autoReverseEngaged = true;
                car->_gearCmd = CMD_GEAR_R - CMD_GEAR_N;
            }
        }
        else if ((car->_brakeCmd > car->_accelCmd) && (car->_speed_x > -1.0) && (car->_speed_x < 1.0))
        {
            d.autoReverseEngaged = false;
            car->_gearCmd = CMD_GEAR_1 - CMD_GEAR_N;
        }
        else
            car->_gearCmd = CMD_GEAR_R - CMD_GEAR_N;
    }
}

static void driveManual(Driver &d, tCarElt *car)
{
    if (d.transmission != GEAR_MODE_SEQ)
        return;
    if (d.edgeUp[BUTTON_GEAR_UP])
    {
        if (car->_gear > -1 && car->_gear < car->_gearNb - 1)
            car->_gearCmd++;
        else if (d.seqShftAllowNeutral && car->_gear == -1)
            car->_gearCmd = 0;
        else if (car->_gear == -1)
            car->_gearCmd = 1;
    }
    if (d.edgeUp[BUTTON_GEAR_DOWN])
    {
        if (car->_gear > 1)
            car->_gearCmd--;
        else if (d.seqShftAllowNeutral && car->_gear == 1)
            car->_gearCmd = 0;
        else if (d.seqShftAllowReverse && car->_gear < 2)
            car->_gearCmd = -1;
    }
}

static void humanDrive(Driver &d, tCarElt *car, tSituation *s)
{
    commonDrive(d, car, s);
    if (d.transmission == GEAR_MODE_AUTO)
        driveAuto(d, car);
    else
        driveManual(d, car);
    if (d.autoClutch && car->_clutchCmd == 0.0f)
        car->_clutchCmd = autoClutch(d, car->_gear, car->_gearCmd, car);
    commonBrake(d, car);
}

static bool yes(const char *value)
{
    return value && strcmp(value, HM_VAL_YES) == 0;
}

static void readCommands(Driver &d, int robotIndex)
{
    void *prefs = GfParmReadFileLocal(HM_PREF_FILE, GFPARM_RMODE_STD | GFPARM_RMODE_CREAT);
    char section[256];
    snprintf(section, sizeof(section), "%s/%s/%d", HM_SECT_PREF, HM_LIST_DRV, robotIndex);
    const char *prm = GfParmGetStr(prefs, section, HM_ATT_TRANS, HM_VAL_AUTO);
    if (!strcmp(prm, HM_VAL_AUTO))
        d.transmission = GEAR_MODE_AUTO;
    else if (!strcmp(prm, HM_VAL_SEQ))
        d.transmission = GEAR_MODE_SEQ;
    else if (!strcmp(prm, HM_VAL_HBOX))
        d.transmission = GEAR_MODE_HBOX;
    else
        d.transmission = GEAR_MODE_GRID;
    d.paramAbs = yes(GfParmGetStr(prefs, section, HM_ATT_ABS, HM_VAL_YES));
    d.paramAsr = yes(GfParmGetStr(prefs, section, HM_ATT_ASR, HM_VAL_YES));
    prm = GfParmGetStr(prefs, HM_SECT_PREF, HM_ATT_CONTROL, HM_VAL_MOUSE);
    prm = GfParmGetStr(prefs, section, HM_ATT_CONTROL, prm);
    const char *defaults = !strcmp(prm, HM_VAL_KEYBOARD) ? HM_SECT_KEYBPREF : HM_SECT_MOUSEPREF;
    d.mouseControlUsed = false;
    for (int c = 0; c < commandCount; c++)
    {
        const CommandSpec &spec = commandSpecs[c];
        Command &cmd = d.commands[c];
        cmd = {spec.type, spec.val, spec.min, spec.minVal, spec.max, spec.sens, spec.pow, spec.spdSens, spec.deadZone};
        prm = GfctrlGetNameByRef(spec.type, spec.val);
        prm = GfParmGetStr(prefs, defaults, spec.name, prm);
        prm = GfParmGetStr(prefs, section, spec.name, prm);
        if (!prm || strlen(prm) == 0)
        {
            cmd.type = GFCTRL_TYPE_NOT_AFFECTED;
            continue;
        }
        tCtrlRef *ref = GfctrlGetRefByName(prm);
        cmd.type = ref->type;
        cmd.val = ref->index;
        if (spec.minName)
        {
            cmd.min = (float)GfParmGetNum(prefs, defaults, spec.minName, (char *)NULL, (tdble)cmd.min);
            cmd.min = cmd.minVal = (float)GfParmGetNum(prefs, section, spec.minName, (char *)NULL, (tdble)cmd.min);
        }
        if (spec.maxName)
        {
            cmd.max = (float)GfParmGetNum(prefs, defaults, spec.maxName, (char *)NULL, (tdble)cmd.max);
            cmd.max = (float)GfParmGetNum(prefs, section, spec.maxName, (char *)NULL, (tdble)cmd.max);
        }
        if (spec.sensName)
        {
            cmd.sens = (float)GfParmGetNum(prefs, defaults, spec.sensName, (char *)NULL, (tdble)cmd.sens);
            cmd.sens = (float)GfParmGetNum(prefs, section, spec.sensName, (char *)NULL, (tdble)cmd.sens);
            if (cmd.sens <= 0.0)
                cmd.sens = 1.0e-6;
        }
        if (spec.powName)
        {
            cmd.pow = (float)GfParmGetNum(prefs, defaults, spec.powName, (char *)NULL, (tdble)cmd.pow);
            cmd.pow = (float)GfParmGetNum(prefs, section, spec.powName, (char *)NULL, (tdble)cmd.pow);
        }
        if (spec.spdSensName)
        {
            cmd.spdSens = (float)GfParmGetNum(prefs, defaults, spec.spdSensName, (char *)NULL, (tdble)cmd.spdSens);
            cmd.spdSens = (float)GfParmGetNum(prefs, section, spec.spdSensName, (char *)NULL, (tdble)cmd.spdSens);
            if (cmd.spdSens < 0.0)
                cmd.spdSens = 0.0;
        }
        if (spec.deadZoneName)
        {
            cmd.deadZone = (float)GfParmGetNum(prefs, defaults, spec.deadZoneName, (char *)NULL, (tdble)cmd.deadZone);
            cmd.deadZone = (float)GfParmGetNum(prefs, section, spec.deadZoneName, (char *)NULL, (tdble)cmd.deadZone);
            if (cmd.deadZone < 0.0)
                cmd.deadZone = 0.0;
            else if (cmd.deadZone > 1.0)
                cmd.deadZone = 1.0;
        }
        if (cmd.min > cmd.max)
            std::swap(cmd.min, cmd.max);
        if (cmd.type == GFCTRL_TYPE_MOUSE_AXIS)
            d.mouseControlUsed = true;
    }
    prm = GfParmGetStr(prefs, defaults, HM_ATT_REL_BUT_NEUTRAL, HM_VAL_YES);
    d.relButNeutral = yes(GfParmGetStr(prefs, section, HM_ATT_REL_BUT_NEUTRAL, prm));
    prm = GfParmGetStr(prefs, defaults, HM_ATT_SEQSHFT_ALLOW_NEUTRAL, HM_VAL_YES);
    d.seqShftAllowNeutral = yes(GfParmGetStr(prefs, section, HM_ATT_SEQSHFT_ALLOW_NEUTRAL, prm));
    prm = GfParmGetStr(prefs, defaults, HM_ATT_SEQSHFT_ALLOW_REVERSE, HM_VAL_YES);
    d.seqShftAllowReverse = yes(GfParmGetStr(prefs, section, HM_ATT_SEQSHFT_ALLOW_REVERSE, prm));
    d.autoReverse = yes(GfParmGetStr(prefs, section, HM_ATT_AUTOREVERSE, HM_VAL_YES));
    GfParmReleaseHandle(prefs);
}

static void assistCommands(Driver &d)
{
    const int pedals[] = {CMD_LEFTSTEER, CMD_RIGHTSTEER, CMD_THROTTLE, CMD_BRAKE};
    for (int i = 0; i < 4; i++)
        d.commands[pedals[i]] = {GFCTRL_TYPE_MOUSE_AXIS, i, 0.0f, 0.0f, (float)axisScale, 1.0f, (float)(1.0 / axisScale), 0.0f, 0.0f};
    d.paramAbs = d.paramAsr = false;
    d.mouseControlUsed = true;
}

static void shiftPoints(Driver &d, tCarElt *car)
{
    char midx[64];
    struct tEdesc
    {
        tdble rpm;
        tdble tq;
        tdble drpm;
        tdble dtq;
    };
    sprintf(midx, "%s/%s", SECT_ENGINE, ARR_DATAPTS);
    int IMax = GfParmGetEltNb(car->_carHandle, midx);
    std::vector<tEdesc> Edesc(IMax + 1);
    for (int i = 0; i < IMax; i++)
    {
        sprintf(midx, "%s/%s/%d", SECT_ENGINE, ARR_DATAPTS, i + 1);
        Edesc[i].rpm = GfParmGetNum(car->_carHandle, midx, PRM_RPM, (char *)NULL, car->_enginerpmMax);
        Edesc[i].tq = GfParmGetNum(car->_carHandle, midx, PRM_TQ, (char *)NULL, 0.0f);
        Edesc[i].drpm = 0;
        Edesc[i].dtq = 0;
        if (i > 0)
        {
            Edesc[i - 1].drpm = Edesc[i].rpm - Edesc[i - 1].rpm;
            Edesc[i - 1].dtq = Edesc[i].tq - Edesc[i - 1].tq;
        }
    }
    for (int i = 0; i < MAX_GEARS; i++)
        d.shiftThld[i] = 10000.0;
    for (int i = 2; i < car->_gearNb; i++)
    {
        double rpm;
        double newrpm;
        double curTorque = 0;
        double nextTorque = 0;
        if (car->_gearRatio[i] == 0)
            continue;
        for (rpm = car->_enginerpmMaxTq; rpm < car->_enginerpmRedLine; rpm += 10)
        {
            curTorque = 0;
            nextTorque = 0;
            newrpm = rpm * car->_gearRatio[i + 1] / car->_gearRatio[i];
            for (int a = 0; a < IMax - 1; a++)
            {
                if (rpm >= Edesc[a].rpm && rpm < Edesc[a + 1].rpm)
                {
                    curTorque = (Edesc[a].tq + Edesc[a].dtq * (rpm - Edesc[a].rpm) / Edesc[a].drpm) * car->_gearRatio[i];
                    break;
                }
            }
            for (int a = 0; a < IMax - 1; a++)
            {
                if (newrpm >= Edesc[a].rpm && newrpm < Edesc[a + 1].rpm)
                {
                    nextTorque = (Edesc[a].tq + Edesc[a].dtq * (newrpm - Edesc[a].rpm) / Edesc[a].drpm) * car->_gearRatio[i + 1];
                    break;
                }
            }
            if (nextTorque > curTorque)
                break;
        }
        rpm = MIN(rpm, car->_enginerpmRedLine * sdUpshiftShare);
        d.shiftThld[i] = rpm * car->_wheelRadius(2) / car->_gearRatio[i];
    }
}

static void clutchSetup(Driver &d, tCarElt *car)
{
    const char *traintype = GfParmGetStr(car->_carHandle, SECT_DRIVETRAIN, PRM_TYPE, VAL_TRANS_RWD);
    if (!strcmp(traintype, VAL_TRANS_RWD))
        d.driveTrain = TRANS_RWD;
    else if (!strcmp(traintype, VAL_TRANS_FWD))
        d.driveTrain = TRANS_FWD;
    else if (!strcmp(traintype, VAL_TRANS_4WD))
        d.driveTrain = TRANS_4WD;
    d.autoClutch = true;
    d.maxClutchTime = GfParmGetNum(car->_carHandle, SECT_GEARBOX, PRM_SHIFTTIME, (char *)NULL, 0.2f);
    switch (car->_skillLevel)
    {
    case ARCADE:
    case SEMI_ROOKIE:
    case ROOKIE:
        d.maxClutchTime *= 1.4;
        break;
    case AMATEUR:
        d.maxClutchTime *= 1.3;
        break;
    case SEMI_PRO:
        d.maxClutchTime *= 1.2;
        break;
    case PRO:
        break;
    }
}

static double clampTo(double value, double low, double high)
{
    return std::max(low, std::min(high, value));
}

static void deliver(Driver &d, int button, bool pressed)
{
    if (keysLive)
        d.held[button] = pressed;
}

static void setAnalog(Driver &d, bool analog, double steer, double throttle, double brake)
{
    double nextSteer = clampTo(steer, -1.0, 1.0);
    double nextThrottle = clampTo(throttle, 0.0, 1.0);
    double nextBrake = clampTo(brake, 0.0, 1.0);
    d.fresh = d.fresh || nextSteer != d.in.steer || nextThrottle != d.in.throttle || nextBrake != d.in.brake;
    d.in.analog = analog;
    d.in.steer = nextSteer;
    d.in.throttle = nextThrottle;
    d.in.brake = nextBrake;
}

static int steerKindOf(double value)
{
    if (value == SD_STEER_WHEEL)
        return SD_STEER_WHEEL;
    return value != 0 ? SD_STEER_STICK : SD_STEER_TILT;
}

static void setButton(Driver &d, int button, bool pressed)
{
    d.in.keys[button] = pressed;
    deliver(d, button, pressed);
}

static bool wants(const double *wanted, int control)
{
    return wanted[control] >= 0;
}

static int pick(const double *wanted, int control)
{
    return wants(wanted, control) ? (wanted[control] != 0 ? 1 : 0) : -1;
}

static void applyControls(int index, const double *wanted)
{
    if (wants(wanted, CONTROL_MODE))
        sdEnergyPickMode(index, (int)wanted[CONTROL_MODE]);
    if (wants(wanted, CONTROL_FUEL_MIX))
        sdEnergyPickFuelMix(index, (int)wanted[CONTROL_FUEL_MIX]);
    if (wants(wanted, CONTROL_OVERTAKE))
        sdEnergyPickOvertake(index, wanted[CONTROL_OVERTAKE] != 0);
    if (wants(wanted, CONTROL_STRAIGHT_ASSIST) || wants(wanted, CONTROL_STRAIGHT_ARMED))
        sdEnergyPickStraight(index, pick(wanted, CONTROL_STRAIGHT_ASSIST), pick(wanted, CONTROL_STRAIGHT_ARMED));
    if (wants(wanted, CONTROL_BRAKE_BIAS))
        sdEnergyPickBrakeBias(index, wanted[CONTROL_BRAKE_BIAS]);
    if (wants(wanted, CONTROL_DIFFERENTIAL))
        sdEnergyPickDifferential(index, wanted[CONTROL_DIFFERENTIAL]);
}

void sdInputSetup(int index, void *setup)
{
    Driver &d = driverOf(index);
    d.brakeRep = GfParmGetNum(setup, (char *)SECT_BRKSYST, PRM_BRKREP, (char *)NULL, 0.5);
    d.brakeCorr = GfParmGetNum(setup, (char *)SECT_BRKSYST, PRM_BRKCOR_FR, (char *)NULL, 0.0f);
    d.useESP = d.brakeCorr != 0;
}

void sdInputNewRace(tCarElt *car, int robotIndex)
{
    Driver &d = driverOf(car->index);
    if (d.assist)
    {
        for (int b = BUTTON_LEFT; b <= BUTTON_DOWN; b++)
            d.in.keys[b] = false;
        d.steer = d.steerHeld = d.throttle = d.brake = 0;
        d.traction = 1.0;
        d.braking = 1.0;
        d.launching = true;
    }
    readCommands(d, robotIndex);
    if (d.assist)
        assistCommands(d);
    std::fill(d.shiftThld, d.shiftThld + MAX_GEARS + 1, 0.0f);
    shiftPoints(d, car);
    clutchSetup(d, car);
    d.clutchTime = 0;
    d.manual = false;
    d.autoReverseEngaged = false;
    d.prevLeftSteer = d.prevRightSteer = 0;
    d.paccel = d.pbrake = 0;
    d.brakeFront = d.brakeRear = d.brakeLeft = d.brakeRight = 1.0f;
    d.lastPitStopLap = 0;
    std::fill(d.held, d.held + BUTTONS, false);
    std::fill(d.keyState, d.keyState + BUTTONS, 0);
    std::fill(d.edgeDn, d.edgeDn + BUTTONS, 0);
    std::fill(d.edgeUp, d.edgeUp + BUTTONS, 0);
    if (d.mouseControlUsed)
    {
        int sw, sh, vw, vh;
        GfScrGetSize(&sw, &sh, &vw, &vh);
        d.axisX = sw / 2;
        d.axisY = sh / 2;
    }
    d.centreAxes = d.mouseControlUsed;
    car->_oldglance = 0;
    car->_glance = 0;
    car->_lookback = false;
}

void sdInputDrive(tCarElt *car, tSituation *s, double limit)
{
    Driver &d = driverOf(car->index);
    double tick = s->deltaTime;
    double since = s->currentTime - d.clock;
    s->deltaTime = since > 0 && since < limit ? since : limit;
    assistUpdate(d, car, s->deltaTime);
    if ((car->_state & RM_CAR_STATE_NO_SIMU) == 0)
        humanDrive(d, car, s);
    launch(d, car, s);
    applyHold(d, car);
    sdCarStatusDriveLimit(car);
    s->deltaTime = tick;
    d.clock = s->currentTime;
}

void sdInputDriving(tCarElt *car, int robotIndex, bool assist, bool antiLock, bool sequential)
{
    Driver &d = driverOf(car->index);
    d.assist = assist;
    d.antiLock = antiLock;
    sdInputNewRace(car, robotIndex);
    d.transmission = sequential ? GEAR_MODE_SEQ : GEAR_MODE_AUTO;
}

void sdInputRelaunch()
{
    for (Driver &d : drivers)
        d.launching = true;
}

void sdInputState(double *out)
{
    const Driver &d = viewed();
    out[0] = d.steer;
    out[1] = d.throttle;
    out[2] = d.brake;
    out[3] = d.traction;
    out[4] = d.braking;
}

static bool boundTo(const Driver &d, int command, int key)
{
    return d.commands[command].type == GFCTRL_TYPE_KEYBOARD && d.commands[command].val == key;
}

void sdInputKey(int key, int state)
{
    Driver &d = viewed();
    bool pressed = state == GFUI_KEY_DOWN;
    int arrow = arrowOf(key);
    if (arrow >= 0)
        setButton(d, arrow, pressed);
    if (boundTo(d, CMD_UP_SHFT, key))
        setButton(d, BUTTON_GEAR_UP, pressed);
    if (boundTo(d, CMD_DN_SHFT, key))
        setButton(d, BUTTON_GEAR_DOWN, pressed);
}

bool sdInputFresh(int index)
{
    Driver &d = driverOf(index);
    bool fresh = d.fresh && d.in.analog && !d.in.steerDirect;
    d.fresh = false;
    return fresh;
}

void sdInputSave(int index, SdStateOut &out)
{
    visitFields(driverOf(index), [&](auto &field) { out.put(&field, sizeof(field)); });
}

void sdInputLoad(int index, SdStateIn &in)
{
    visitFields(driverOf(index), [&](auto &field) { in.get(&field, sizeof(field)); });
}

extern "C" {

EMSCRIPTEN_KEEPALIVE void sdInputRelease()
{
    Driver &d = viewed();
    for (int b = BUTTON_LEFT; b <= BUTTON_DOWN; b++)
        d.in.keys[b] = false;
}

EMSCRIPTEN_KEEPALIVE void sdInputAnalog(int active, double steerValue, double throttleValue, double brakeValue)
{
    setAnalog(viewed(), active != 0, steerValue, throttleValue, brakeValue);
}

EMSCRIPTEN_KEEPALIVE void sdCarAids(int index, int assist, int antiLock)
{
    if (index < 0)
        return;
    Driver &d = driverOf(index);
    d.assist = assist != 0;
    d.antiLock = antiLock != 0;
}

EMSCRIPTEN_KEEPALIVE void sdInputAssist(int on)
{
    viewed().assist = on != 0;
}

EMSCRIPTEN_KEEPALIVE void sdInputAntiLock(int on)
{
    viewed().antiLock = on != 0;
}

EMSCRIPTEN_KEEPALIVE void sdInputSteerDirect(int on)
{
    viewed().in.steerDirect = on != 0;
}

EMSCRIPTEN_KEEPALIVE void sdInputStick(int kind)
{
    viewed().in.steerKind = steerKindOf(kind);
}

EMSCRIPTEN_KEEPALIVE void sdInputSpeedLimit(double metresPerSecond)
{
    viewed().in.speedLimit = metresPerSecond;
}

EMSCRIPTEN_KEEPALIVE void sdInputPitHold(int on)
{
    viewed().in.pitHold = on != 0;
}

EMSCRIPTEN_KEEPALIVE int sdCarInput(int index, const double *values)
{
    if (index < 0 || !ReInfo || index >= ReInfo->s->_ncars)
        return 0;
    Driver &d = driverOf(index);
    setAnalog(d, values[SD_INPUT_ANALOG] != 0, values[SD_INPUT_STEER], values[SD_INPUT_THROTTLE], values[SD_INPUT_BRAKE]);
    d.in.clutch = clampTo(values[SD_INPUT_CLUTCH], 0.0, 1.0);
    const int buttons[BUTTONS] = {SD_INPUT_LEFT, SD_INPUT_RIGHT, SD_INPUT_ACCELERATE, SD_INPUT_DECELERATE, SD_INPUT_GEAR_UP, SD_INPUT_GEAR_DOWN};
    for (int b = 0; b < BUTTONS; b++)
        setButton(d, b, values[buttons[b]] != 0);
    d.in.steerDirect = values[SD_INPUT_STEER_DIRECT] != 0;
    d.in.steerKind = steerKindOf(values[SD_INPUT_STICK]);
    d.in.speedLimit = values[SD_INPUT_SPEED_LIMIT];
    d.in.pitHold = values[SD_INPUT_PIT_HOLD] != 0;
    applyControls(index, &values[SD_INPUT_ENERGY_MODE]);
    return 1;
}

}
