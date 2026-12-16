#ifndef SD_WEB_SESSION_H
#define SD_WEB_SESSION_H

#include <raceman.h>

bool sdFieldActive();
int sdFieldBay(int garage, int seat);
double sdFieldStopBox(int garage, int seat);
int sdPitCompound(int index);
double sdSessionStartClock();
bool sdSessionStartPlace(int index, int slot, int bay, double *distance, double *lateral);
void sdSessionBegin(tSituation *s);
void sdSessionTick(tSituation *s);
void sdSessionAfterStep(tSituation *s);
bool sdSessionCarVisible(int index);
int sdSessionKindOf();
int sdSessionTotalLaps();
bool sdSessionRacing(int index);
bool sdSessionFinished(int index);
int sdSessionPositionOf(int index);
void sdSessionDisqualify(int index);
int sdSessionStartSlot(int index);
double sdSessionReferenceLap();
bool sdSessionChequered();
void sdSessionRestartTiming(tSituation *s);
void sdSessionClearPlans();

#endif
