# The import page's backdrop (src/install/installer.cpp): h4/art/install_bg.h4bg (editor/tools/
# make_install_bg.py: the bestiary collage, 1600x1000, palette + zlib) built into the app as
# install_bg.inc (a byte array).
#
#   h4_install_bg(<target>)   src/install/installer.cpp of <target> includes it (from the build folder)
function(h4_install_bg target)
  set(file "${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../art/install_bg.h4bg")
  if(NOT EXISTS "${file}")
    message(FATAL_ERROR "no ${file}: run editor/tools/make_install_bg.py")
  endif()
  set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${file}")
  file(READ "${file}" hex HEX)
  string(REGEX REPLACE "([0-9a-f][0-9a-f])" "0x\\1," hex "${hex}")
  set(inc "${CMAKE_CURRENT_BINARY_DIR}/install_bg.inc")
  file(CONFIGURE OUTPUT "${inc}" CONTENT "// Made by h4/cmake/install_bg.cmake from h4/art/install_bg.h4bg: do not edit.\nstatic const unsigned char kInstallBg[] = {${hex}};\n" @ONLY)
  target_include_directories(${target} PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
  get_target_property(sources ${target} SOURCES)
  foreach(s IN LISTS sources)
    if(s MATCHES "install/installer\\.cpp$")
      set_property(SOURCE "${s}" TARGET_DIRECTORY ${target} APPEND PROPERTY OBJECT_DEPENDS "${inc}")
    endif()
  endforeach()
endfunction()
