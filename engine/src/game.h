#ifndef SD_WEB_GAME_H
#define SD_WEB_GAME_H

#include <cstddef>
#include <cstring>
#include <vector>
#include <car.h>
#include <raceman.h>

struct SdStateOut
{
    unsigned char *data;
    size_t size;
    void put(const void *value, size_t bytes)
    {
        if (data)
            memcpy(data + size, value, bytes);
        size += bytes;
    }
};

struct SdStateIn
{
    const unsigned char *data;
    size_t size;
    void get(void *value, size_t bytes)
    {
        memcpy(value, data + size, bytes);
        size += bytes;
    }
};

void sdTyresSave(int index, SdStateOut &out);
void sdTyresLoad(int index, SdStateIn &in);
void sdEnergySave(int index, SdStateOut &out);
void sdEnergyLoad(int index, SdStateIn &in);
void sdCarStatusSave(int index, SdStateOut &out);
void sdCarStatusLoad(int index, SdStateIn &in);
void sdInputSave(int index, SdStateOut &out);
void sdInputLoad(int index, SdStateIn &in);

enum SdInputIndex
{
    SD_INPUT_ANALOG,
    SD_INPUT_STEER,
    SD_INPUT_THROTTLE,
    SD_INPUT_BRAKE,
    SD_INPUT_CLUTCH,
    SD_INPUT_LEFT,
    SD_INPUT_RIGHT,
    SD_INPUT_ACCELERATE,
    SD_INPUT_DECELERATE,
    SD_INPUT_GEAR_UP,
    SD_INPUT_GEAR_DOWN,
    SD_INPUT_STEER_DIRECT,
    SD_INPUT_SPEED_LIMIT,
    SD_INPUT_PIT_HOLD,
    SD_INPUT_STICK,
    SD_INPUT_ENERGY_MODE,
    SD_INPUT_FUEL_MIX,
    SD_INPUT_OVERTAKE,
    SD_INPUT_STRAIGHT_ASSIST,
    SD_INPUT_STRAIGHT_ARMED,
    SD_INPUT_BRAKE_BIAS,
    SD_INPUT_DIFFERENTIAL,
    SD_INPUT_SIZE
};

enum SdSteerKind
{
    SD_STEER_TILT,
    SD_STEER_STICK,
    SD_STEER_WHEEL
};

struct SdPhysicsEngine
{
    void configureCar(tCarElt *car);
};

SdPhysicsEngine &RePhysicsEngine();

extern tRmInfo *ReInfo;

const double sdUpshiftShare = 0.93;
const double sdDownshiftShare = 0.68;

void sdInitWeather();
void sdInitStartingGrid();
void sdCameraReset();
void sdCameraUpdate(tCarElt *car, tSituation *s, double *out);
void sdInputSetup(int index, void *setup);
void sdInputNewRace(tCarElt *car, int robotIndex);
void sdInputDrive(tCarElt *car, tSituation *s, double limit);
void sdInputKey(int key, int state);
void sdInputDriving(tCarElt *car, int robotIndex, bool assist, bool antiLock, bool sequential);
void sdInputRelaunch();
bool sdInputFresh(int index);
void sdInputState(double *out);
void sdCarStatusReset(tCarElt *car);
void sdCarStatusStep(tCarElt *car, double dt);
void sdCarsTumbleStep(tSituation *s, double dt);
void sdCarTumblePose(int index, tCarElt *car, double *out);
bool sdCarHumanSeat(int index);
bool sdCarAutopilot(int index);
bool sdCarHuman(int index);
bool sdCarPuppet(int index);
int sdViewCar();
double sdDamageDrag(int index);
double sdCarDamageShare(int index);
double sdCarWreckage(int index);
double sdCarAeroShare(int index);
double sdCarDamageGrip(int index);
void sdCarStatusRepair(int index);
void sdCarStatusTeleported(int index);
double sdDamagePower(int index);
bool sdDamageStraightAllowed(int index);
void sdDamageScrape(int index, double amount);
int sdDamageLimit();
double sdCarStatusReplaceWing(int index);
void sdCarStatusDriveLimit(tCarElt *car);
void sdCarStatusPrepare(tCarElt *car);
void sdObstaclesStep(tSituation *s);
void sdObstacleFixed(double x, double y, double radius);
int sdSurfaceClass(const tTrackSeg *seg);
void sdGravelInit(tTrack *track);
void sdNearestSegmentInit(tTrack *track);
tTrackSeg *sdNearestSegment(double x, double y);
void sdKerbInit(tTrack *track);
tTrackSeg *sdKerbSeg(tTrackSeg *seg, tdble toRight);
tdble sdKerbRise(const tTrackSurface *surface, tdble along, tdble across, tdble width, tdble height);
std::vector<std::vector<double>> sdTrackRows(tTrack *track, const char *section, int fields);
void sdRoadEdgeInit(tTrack *track);
bool sdRoadEdgeSurface(tTrkLocPos *p, bool (*gravelAt)(double distance, double lateral));
double sdRoadEdgeRise(const tTrkLocPos *p);
bool sdRoadEdgeAt(const tTrkLocPos &p, double *distance, double *lateral, double *room);
void sdOpenCornerInit(tTrack *track);
tTrackSeg *sdOpenCornerFrom(tTrackSeg *seg, tdble x, tdble y, tTrkLocPos *p, int type);
double sdOpenCornerRise(tTrkLocPos *p);
bool sdGravelSealedAt(tTrackSeg *near, double x, double y);
void sdTyresReset(tCarElt *car);
void sdTyresStep(tCarElt *car, double dt);
void sdTyresService(int index, int compound);
void sdTyreLoads(int index, double *out);
void sdTyresSetTrackGrip(double grip);
double sdTyresGrip(int index);
double sdTyresWeakestAxle(int index);
double sdTyresWetShare(int index);
double sdTyresWetShareAt(int index, double water);
double sdWeatherLineShare(double offset);
double sdTyresHeat(int index);
double sdTyresWorstWear(int index);
double sdTyresWorstLeak(int index);
int sdTyresCompound(int index);
int sdTyresAge(int index);
void sdTyreContact(int index, int wheel, double amount);
void sdTyreCrush(int index, int wheel, double amount);
void sdTyreDetach(int index, int wheel);
bool sdTyreFlat(int index, int wheel);
double sdTyresFrontLift(int index);
double sdTyresRearLift(int index);
void sdEnergyReset(tCarElt *car);
void sdEnergyStep(tCarElt *car, double dt);
void sdEnergyRestore(int index);
void sdEnergySetMode(int index, int value);
void sdEnergyPickMode(int index, int value);
void sdEnergyPickFuelMix(int index, int value);
void sdEnergyPickOvertake(int index, bool armed);
void sdEnergyPickBrakeBias(int index, double share);
void sdEnergyPickDifferential(int index, double percent);
void sdEnergyPickStraight(int index, int assisted, int armed);
double sdEnergyBatteryShare(int index);
void sdEnergyArmOvertake(int index);
bool sdEnergyOvertakeActive(int index);
double sdEnergyLastLapFuel(int index);
double sdEnergyStraightOpen(int index);
void sdEnergyLoadZones(tTrack *track);
double sdEnergySignal(int index);
void sdServiceCar(int index, int compound);
void sdCarTeleport(int index, double distance, double lateral);
void sdCarSlowTo(int index, double speed);
int sdCarToGrid(int index, int slot);
void sdCarSetFuel(int index, double litres);
void sdEnergySetPerformance(int index, double factor);
void sdWeatherReset();
void sdWeatherStep(tSituation *s, double dt);
double sdWeatherWaterAt(double distance, double toMiddle);
double sdWeatherWheelWater(tCarElt *car, int wheel);
double sdWeatherCarWater(tCarElt *car);
double sdWeatherFutureLine(double seconds);
bool sdWeatherLowGrip();
bool sdWeatherWetCompound(int compound);
int sdWeatherIdealCompound(double water, int dryChoice);
void sdWakeReset(tTrack *track, int cars);
void sdWakeStep(tSituation *s, double dt);
double sdWakeDownforce(int index);

const int SD_TYRE_LOAD_FIELDS = 5;
const int SD_CAR_TYRE_LOADS = 51;
const int SD_CAR_STRIDE = SD_CAR_TYRE_LOADS + 4 * SD_TYRE_LOAD_FIELDS;

enum SdFrameIndex
{
    SD_TIME = 0,
    SD_POSMAT = 1,
    SD_WHEELS = 17,
    SD_SPEED = 45,
    SD_RPM,
    SD_RPM_REDLINE,
    SD_GEAR,
    SD_LAPS,
    SD_CUR_LAP_TIME,
    SD_LAST_LAP_TIME,
    SD_BEST_LAP_TIME,
    SD_DIST_FROM_START,
    SD_TO_MIDDLE,
    SD_STEER,
    SD_ACCEL,
    SD_BRAKE,
    SD_RACE_STATE,
    SD_DAMMAGE,
    SD_CAMERA,
    SD_BRAKE_TEMP = SD_CAMERA + 24,
    SD_REAR_FLAP = SD_BRAKE_TEMP + 4,
    SD_ENERGY_SIGNAL,
    SD_TYRE_LOADS,
    SD_FRAME_SIZE = SD_TYRE_LOADS + 4 * SD_TYRE_LOAD_FIELDS
};

#endif
