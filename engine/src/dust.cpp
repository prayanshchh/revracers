#include <algorithm>
#include <cmath>
#include <emscripten/emscripten.h>
#include <robottools.h>

#include "sim.h"
#include "game.h"

namespace
{
const int dustFields = 6;
const int grassSurface = 2;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int sdCarsDust(double *out, int limit)
{
    int count = std::min(limit, ReInfo->s->_ncars);
    for (int index = 0; index < count; index++)
    {
        const tCar &car = SimCarTable[index];
        const tCarElt *elt = car.carElt;
        tTrackSeg *main = car.trkPos.seg;
        for (int i = 0; i < 4; i++)
        {
            double *w = &out[(index * 4 + i) * dustFields];
            const tWheel &wheel = car.wheel[i];
            const tTrackSeg *under = wheel.trkPos.seg;
            int surface = sdSurfaceClass(under);
            if (surface == grassSurface && sdGravelSealedAt(main, wheel.pos.x, wheel.pos.y))
                surface = 0;
            double edge = 0.0;
            if (main)
            {
                tTrkLocPos along;
                RtTrackGlobal2Local(main, wheel.pos.x, wheel.pos.y, &along, TR_LPOS_MAIN);
                edge = (along.seg ? along.seg->width : main->width) * 0.5 - std::fabs(along.toMiddle);
            }
            w[0] = surface;
            w[1] = under && under->type2 != TR_MAIN ? 1.0 : 0.0;
            w[2] = edge;
            w[3] = std::hypot(elt->_wheelSlipSide(i), elt->_wheelSlipAccel(i));
            w[4] = elt->_wheelFz(i);
            w[5] = elt->_skid[i];
        }
    }
    return count;
}

}
