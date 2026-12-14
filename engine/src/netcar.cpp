#include <cmath>
#include <emscripten/emscripten.h>

#include <car.h>
#include <raceman.h>
#include <robottools.h>

#include "game.h"
#include "session.h"
#include "sim.h"

namespace
{

const int netFields = 26;
const int poseFields = 17;

bool validCar(int index)
{
    return ReInfo && index >= 0 && index < ReInfo->s->_ncars;
}

void putDyn(const tPosd &pos, double *out)
{
    out[0] = pos.x;
    out[1] = pos.y;
    out[2] = pos.z;
    out[3] = pos.ax;
    out[4] = pos.ay;
    out[5] = pos.az;
}

void takeDyn(tPosd &pos, const double *in)
{
    pos.x = (tdble)in[0];
    pos.y = (tdble)in[1];
    pos.z = (tdble)in[2];
    pos.ax = (tdble)in[3];
    pos.ay = (tdble)in[4];
    pos.az = (tdble)in[5];
}

}

extern "C" {

EMSCRIPTEN_KEEPALIVE int sdCarsNet(double *out)
{
    int count = ReInfo->s->_ncars;
    for (int i = 0; i < count; i++)
    {
        const tCar &car = SimCarTable[i];
        const tCarElt &elt = ReInfo->carList[i];
        double *c = &out[i * netFields];
        putDyn(car.DynGCg.pos, c);
        putDyn(car.DynGCg.vel, c + 6);
        c[12] = car.DynGCg.acc.x;
        c[13] = car.DynGCg.acc.y;
        c[14] = car.DynGCg.acc.z;
        c[15] = car.DynGCg.acc.az;
        c[16] = elt._steerCmd;
        c[17] = elt._accelCmd;
        c[18] = elt._brakeCmd;
        c[19] = elt._gear;
        c[20] = elt._enginerpm;
        c[21] = sdTyresCompound(i);
        c[22] = sdEnergyStraightOpen(i);
        c[23] = sdEnergySignal(i);
        c[24] = elt._state;
        c[25] = sdSessionCarVisible(i) ? 1 : 0;
    }
    return count;
}

EMSCRIPTEN_KEEPALIVE void sdCarsPose(const double *in, int count)
{
    for (int k = 0; k < count; k++)
    {
        const double *p = &in[k * poseFields];
        int index = (int)p[0];
        if (!validCar(index) || !sdCarPuppet(index))
            continue;
        tCar *car = &SimCarTable[index];
        tCarElt *elt = &ReInfo->carList[index];
        takeDyn(car->DynGCg.pos, p + 1);
        takeDyn(car->DynGCg.vel, p + 7);
        car->DynGC.pos = car->DynGCg.pos;
        double cosz = cos(p[6]);
        double sinz = sin(p[6]);
        double vx = p[7];
        double vy = p[8];
        car->DynGC.vel.x = (tdble)(vx * cosz + vy * sinz);
        car->DynGC.vel.y = (tdble)(-vx * sinz + vy * cosz);
        car->DynGC.vel.z = (tdble)p[9];
        car->DynGC.vel.ax = (tdble)p[10];
        car->DynGC.vel.ay = (tdble)p[11];
        car->DynGC.vel.az = (tdble)p[12];
        car->DynGC.vel.xy = (tdble)sqrt(vx * vx + vy * vy);
        car->dammage = 0;
        car->fuel = car->fuel > 1 ? car->fuel : 1;
        RtTrackGlobal2Local(car->trkPos.seg, (tdble)p[1], (tdble)p[2], &car->trkPos, TR_LPOS_MAIN);
        elt->pub.DynGCg = car->DynGCg;
        elt->pub.DynGC = car->DynGC;
        elt->_trkPos = car->trkPos;
        elt->_steerCmd = (tdble)p[13];
        elt->_accelCmd = (tdble)p[14];
        elt->_brakeCmd = (tdble)p[15];
        elt->_gearCmd = (int)p[16];
        elt->_clutchCmd = 0;
    }
}

}
