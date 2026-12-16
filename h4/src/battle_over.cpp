// EQmod's hooks jump into its own code in the image's first page and come
// back with `push <continuation>; pushad; jmp cave; ...; popad; ret`: the
// pushed address is where the hooked routine goes on, not a return address.
//
// f_00572F90 (the "battle over" path; called by f_00633390 with this = the
// combat window) is hooked like that at 0x5731FB, the moment the battle
// result is shown. Its cave ends in that `ret`, which the lifted body takes
// as an ordinary return: f_00633390 then gets its window register back from
// the cave's `popad` and walks the window's listener list through the wrong
// pointer (read at 0xA0F0A0F0; the message is dropped), so retreating from a
// battle froze the game.
//
// The cave is only entered when [esp-0x10] is neither 0 nor 4: other outcomes
// end in EQmod's own `jz 0x57321A` and go to the continuation directly. So
// when the lifted body comes back to us with the frame still on the stack
// (esp at its entry value instead of entry+4, ebp unchanged), carry on at
// 0x57321A: the lifter has that address as a function of its own,
// f_0057321A, which runs the rest of the routine through the shared epilogue
// (0x573558-0x573565) and returns to f_00633390 with the registers the
// original would have left. Replace of 0x572F90 in lifter.manifest.
#include <cstdint>

#include "runtime/ctx.h"
#include "runtime/runtime.h"

namespace recomp::gen {

void f_00572F90_lifted(::recomp::Ctx& c);
void f_0057321A(::recomp::Ctx& c);

void f_00572F90(::recomp::Ctx& c) {
  const uint32_t esp = c.esp, ebp = c.ebp;
  f_00572F90_lifted(c);
  if (c.esp != esp + 4 || c.ebp != ebp) f_0057321A(c);
}

}  // namespace recomp::gen
