#include <raceman.h>
#include <car.h>

#include "session.h"

static const int kindQualifying = 2;

int sdViewCar();

bool sdLoneRun()
{
    return sdSessionKindOf() == kindQualifying;
}

static bool parked(const tCarElt *car)
{
    return sdLoneRun() && car->index != sdViewCar() && (car->_state & RM_CAR_STATE_PIT) != 0;
}

extern "C" void __real__Z11sdTyresStepP6CarEltd(tCarElt *car, double dt);
extern "C" void __real__Z12sdEnergyStepP6CarEltd(tCarElt *car, double dt);
extern "C" void __real__Z15sdCarStatusStepP6CarEltd(tCarElt *car, double dt);

extern "C" void __wrap__Z11sdTyresStepP6CarEltd(tCarElt *car, double dt)
{
    if (!parked(car))
        __real__Z11sdTyresStepP6CarEltd(car, dt);
}

extern "C" void __wrap__Z12sdEnergyStepP6CarEltd(tCarElt *car, double dt)
{
    if (!parked(car))
        __real__Z12sdEnergyStepP6CarEltd(car, dt);
}

extern "C" void __wrap__Z15sdCarStatusStepP6CarEltd(tCarElt *car, double dt)
{
    if (!parked(car))
        __real__Z15sdCarStatusStepP6CarEltd(car, dt);
}
