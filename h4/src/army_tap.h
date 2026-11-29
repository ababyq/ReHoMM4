// Army slots by taps: a tap on a creature slot, then on another, moves the stack (army_tap.cpp).
#pragma once

#include <SDL3/SDL.h>

namespace h4 {
// Each mouse event before the game (random_map_ui.cpp's input hook), with the point in the frame's
// pixels (-1 unknown). True: taken (the second tap, a drag is given in its place).
bool ArmyTapInput(const SDL_Event& e, int fx, int fy);
}  // namespace h4
