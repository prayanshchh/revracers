#include <cstdio>
#include <cstdlib>
#include <vector>

#include <tgf.h>
#include <track.h>

#include "game.h"

std::vector<std::vector<double>> sdTrackRows(tTrack *track, const char *section, int fields)
{
    std::vector<std::vector<double>> rows;
    char name[32];
    for (int entry = 0;; entry++)
    {
        snprintf(name, sizeof(name), "rows %03d", entry);
        const char *cursor = GfParmGetStr(track->params, section, name, nullptr);
        if (!cursor)
            return rows;
        while (*cursor)
        {
            std::vector<double> row(fields);
            for (double &v : row)
            {
                char *end = nullptr;
                v = strtod(cursor, &end);
                if (end == cursor)
                    return rows;
                cursor = *end ? end + 1 : end;
            }
            rows.push_back(row);
        }
    }
}
