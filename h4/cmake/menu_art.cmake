# The main menu's banners' art (src/app_ui/ui.cpp: MenuBanners): h4/art/menu_art.h4ma
# (editor/tools/make_menu_art.py: the original title menu's scroll ribbon with its emblem
# cleaned off, and the map and wheel icons shown over it) built into the app as menu_art.inc
# (a byte array).
#
#   h4_menu_art(<target>)   src/app_ui/ui.cpp of <target> includes it (from the build folder)
function(h4_menu_art target)
  set(file "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../art/menu_art.h4ma")
  if(NOT EXISTS "${file}")
    message(FATAL_ERROR "no ${file}: run editor/tools/make_menu_art.py")
  endif()
  set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${file}")
  file(READ "${file}" hex HEX)
  string(REGEX REPLACE "([0-9a-f][0-9a-f])" "0x\\1," hex "${hex}")
  set(inc "${CMAKE_CURRENT_BINARY_DIR}/menu_art.inc")
  file(CONFIGURE OUTPUT "${inc}" CONTENT "// Made by h4/cmake/menu_art.cmake from h4/art/menu_art.h4ma: do not edit.\nstatic const unsigned char kMenuArt[] = {${hex}};\n" @ONLY)
  target_include_directories(${target} PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
  get_target_property(sources ${target} SOURCES)
  foreach(s IN LISTS sources)
    if(s MATCHES "app_ui/ui\\.cpp$")
      set_property(SOURCE "${s}" TARGET_DIRECTORY ${target} APPEND PROPERTY OBJECT_DEPENDS "${inc}")
    endif()
  endforeach()
endfunction()
