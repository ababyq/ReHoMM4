# Contains code from HoMM4Deadware (https://github.com/LeoDeadware/HoMM4Deadware): Copyright (c) 2026 LeoDeadware, MIT License.
cmake_minimum_required(VERSION 3.25)
project(h4_recomp LANGUAGES C CXX)
# The release version (../VERSION) and its build number (as platforms/env.sh: 0.1 -> 100).
# (Also re-configure when it changes: file(STRINGS) would otherwise keep the version it read first,
# and a build with a bumped VERSION would still call itself the old one — the update check then
# offers the release it is already running.)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/../VERSION")
file(STRINGS "${CMAKE_CURRENT_SOURCE_DIR}/../VERSION" H4_VERSION LIMIT_COUNT 1)
string(STRIP "${H4_VERSION}" H4_VERSION)
string(REGEX MATCH "^([0-9]+)\\.([0-9]+)(\\.([0-9]+))?$" _h4_v "${H4_VERSION}")
if(NOT _h4_v)
  message(FATAL_ERROR "../VERSION is not MAJOR.MINOR[.PATCH]: ${H4_VERSION}")
endif()
set(_h4_patch "${CMAKE_MATCH_4}")
if(_h4_patch STREQUAL "")
  set(_h4_patch 0)
endif()
math(EXPR H4_BUILD "${CMAKE_MATCH_1} * 10000 + ${CMAKE_MATCH_2} * 100 + ${_h4_patch}")

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
# x86recomp's runtime and HLE modules are shared libraries: rebuilding one
# does not relink the game.
set(CMAKE_LINK_DEPENDS_NO_SHARED ON)

set(X86RECOMP_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../third_party/x86recomp"
    CACHE PATH "x86recomp source tree")

enable_testing()
if(IOS)
  # The guest's address space: 1.25 GiB as on the web (web/CMakeLists.txt), not Windows'
  # 2 GiB: without the extended-virtual-addressing entitlement (a free developer account) a
  # 2 GB iPad would not give 2 GiB in one piece. The game reserves far less.
  add_compile_definitions(RECOMP_GUEST_TOP32=0x50000000u)
endif()
add_subdirectory("${X86RECOMP_DIR}" x86recomp)

# The game: runtime + HLE + lifted code (generated/, produced by recomp_lift).
recomp_add_lifted(h4_lifted "${CMAKE_CURRENT_SOURCE_DIR}/generated")
if(TARGET h4_lifted)
  option(H4_DEBUG_HOOKS "Dev instrumentation of lifted functions (needs the replace lines in lifter.manifest)" OFF)
  set(_h4_sources src/main.cpp src/hle_extra.cpp src/resolution.cpp src/smooth.cpp
      src/battle_over.cpp src/mod_loader.cpp)
  list(APPEND _h4_sources src/directplay/dpnet.cpp src/directplay/net.c)
  set_source_files_properties(src/main.cpp PROPERTIES COMPILE_DEFINITIONS H4_DIRECTPLAY)
  if(H4_DEBUG_HOOKS)
    list(APPEND _h4_sources src/debug_hooks.cpp)
  endif()
  # The random map generator (New Game > Scenario > Random map): a port of Tihomir Ivanov's
  # homm4-random-map-generator. Its floating point is kept to plain IEEE operations (no fused
  # multiply-add) so a seed makes the same map on every target.
  set(_h4_random_map src/random_map/bodies.cpp src/random_map/catalog.cpp src/random_map/cjk.cpp src/random_map/container.cpp
      src/random_map/font.cpp src/random_map/generator.cpp src/random_map/objects.cpp
      src/random_map/hero_card.cpp src/random_map/locale.cpp src/random_map/map_settings.cpp src/random_map/panel.cpp src/random_map/art.cpp
      src/random_map/resources.cpp src/random_map/scenario.cpp
      src/random_map/storage.cpp src/random_map/template.cpp src/random_map/templates_shipped.cpp src/random_map/tiles.cpp src/random_map/transitions.cpp)
  set_source_files_properties(${_h4_random_map} PROPERTIES COMPILE_OPTIONS "-ffp-contract=off")
  list(APPEND _h4_sources src/random_map_ui.cpp src/army_tap.cpp src/filter_notice.cpp src/renderer.cpp src/ui_text.cpp ${_h4_random_map})
  set(_h4_libs recomp_runtime recomp_mss32 recomp_dsound recomp_bink recomp_d3d7)
  # H4_DESKTOP_APP: the Linux (Steam Deck) and Mac app builds, made like the mobile ones
  # (platforms/build.sh linux|macos-*): one binary with the in-app installer, the translation and the
  # wings beside it.
  option(H4_DESKTOP_APP "Linux/Mac app build (platforms/build.sh linux|macos-*)" OFF)
  option(H4_WINDOWS_APP "Portable Windows app build (platforms/build.sh windows-x86_64)" OFF)
  # H4_SWITCH_APP: Nintendo Switch homebrew (platforms/build.sh switch): heroes4.elf, packed into an
  # .nro by platforms/switch/package.sh; the soft gfx device (no SDL_GPU there).
  option(H4_SWITCH_APP "Nintendo Switch homebrew build (platforms/build.sh switch)" OFF)
  # H4_OHOS_APP: HarmonyOS (platforms/ohos): libmain.so for SDL's OpenHarmony app shell, packed
  # into a .hap beside README-harmonyos.md's project layout.
  option(H4_OHOS_APP "HarmonyOS app build (platforms/ohos)" OFF)
  if(ANDROID OR IOS OR H4_DESKTOP_APP OR H4_WINDOWS_APP OR H4_SWITCH_APP OR H4_OHOS_APP)
    # The in-app installer (src/install/installer.h): GOG download or the offline installer,
    # unpacked by innoextract (platforms/deps.sh builds it into the prefix).
    list(APPEND _h4_sources src/install/installer.cpp src/install/gog.cpp src/install/inno.cpp
         src/install/manifest.cpp src/install/json.cpp src/install/hash.cpp src/install/zip.cpp
         src/language.cpp src/intro.cpp src/window_mode.cpp src/pad_config.cpp)
    # The settings over the main menu, drawn into the frame (src/menu_button.h, src/app_ui/).
    list(APPEND _h4_sources src/menu_button_drawn.cpp src/app_ui/text.cpp src/app_ui/ui.cpp)
    find_library(H4_INNOEXTRACT recomp_innoextract REQUIRED)
    find_library(H4_LZMA lzma REQUIRED)
    find_path(H4_INNOEXTRACT_INCLUDE recomp_innoextract.h REQUIRED)
    # Homebrew MinGW's zlib package exports zlibstatic, not the Unix -lz
    # name. Keep the native targets on their system zlib.
    if(H4_WINDOWS_APP)
      find_library(H4_ZLIB NAMES zlibstatic REQUIRED)
    else()
      set(H4_ZLIB z)
    endif()
  endif()
  if(H4_DESKTOP_APP AND APPLE)
    # Packed into ReHoMM4.app by platforms/macos/package.sh (SDL3 static, Metal).
    enable_language(OBJCXX)
    add_executable(h4 ${_h4_sources} src/install/platform_desktop.cpp src/menu_button_mac.mm
                   src/install/gog_login_mac.mm src/save_sync_apple.mm src/save_sync.cpp $<TARGET_OBJECTS:h4_lifted>)
    set_source_files_properties(src/menu_button_mac.mm src/install/gog_login_mac.mm src/save_sync_apple.mm
                                PROPERTIES COMPILE_OPTIONS -fobjc-arc)
    set_target_properties(h4 PROPERTIES OUTPUT_NAME heroes4)
    target_compile_definitions(h4 PRIVATE H4_DESKTOP_APP=1)
    target_link_libraries(h4 PRIVATE ${H4_INNOEXTRACT} ${H4_LZMA} z bz2 iconv "-framework AppKit" "-framework WebKit")
  elseif(H4_SWITCH_APP)
    add_executable(h4 ${_h4_sources} src/install/platform_switch.cpp
                   $<TARGET_OBJECTS:h4_lifted>)
    set_target_properties(h4 PROPERTIES OUTPUT_NAME heroes4 SUFFIX ".elf")
    target_compile_definitions(h4 PRIVATE H4_SWITCH_APP=1)
    target_link_libraries(h4 PRIVATE ${H4_INNOEXTRACT} ${H4_LZMA} curl mbedtls mbedx509 mbedcrypto
                          bz2 z nx)
    # Threads without a stack size get 8 MB, not libnx's 128 KB (install/platform_switch.cpp).
    target_link_options(h4 PRIVATE "-Wl,--wrap=pthread_create")
  elseif(H4_DESKTOP_APP)
    add_executable(h4 ${_h4_sources} src/install/platform_desktop.cpp
                   src/save_sync.cpp $<TARGET_OBJECTS:h4_lifted>)
    set_target_properties(h4 PROPERTIES OUTPUT_NAME heroes4 BUILD_WITH_INSTALL_RPATH ON
                          INSTALL_RPATH "$ORIGIN/lib")
    target_compile_definitions(h4 PRIVATE H4_DESKTOP_APP=1 H4_LINUX_APP=1)
    target_link_libraries(h4 PRIVATE ${H4_INNOEXTRACT} ${H4_LZMA} z dl pthread)
    # The C++ runtime inside (the sysroot's is older than many systems', never newer).
    target_link_options(h4 PRIVATE -static-libstdc++ -static-libgcc)
  elseif(H4_WINDOWS_APP)
    # Native desktop plumbing lives separately from the POSIX desktop implementation.
    enable_language(RC)
    add_executable(h4 ${_h4_sources} src/install/installer.cpp src/install/gog.cpp src/install/inno.cpp
                   src/install/manifest.cpp src/install/json.cpp src/install/hash.cpp src/install/platform_windows.cpp
                   src/language.cpp src/intro.cpp src/window_mode.cpp src/pad_config.cpp src/save_sync.cpp
                   windows_icon.rc $<TARGET_OBJECTS:h4_lifted>)
    set_target_properties(h4 PROPERTIES OUTPUT_NAME heroes4)
    target_compile_definitions(h4 PRIVATE H4_DESKTOP_APP=1 H4_WINDOWS_APP=1)
    target_link_libraries(h4 PRIVATE ${H4_INNOEXTRACT} ${H4_LZMA} ${H4_ZLIB} winhttp shell32 ole32 uuid)
    target_link_options(h4 PRIVATE -static-libstdc++ -static-libgcc)
  elseif(ANDROID)
    # SDLActivity loads libmain.so and calls its SDL_main (SDL_main.h).
    add_library(h4 SHARED ${_h4_sources} src/install/platform_android.cpp src/menu_button_android.cpp
                $<TARGET_OBJECTS:h4_lifted>)
    # The map editor: the ✎ button on the main menu, EditorActivity (the HTML Canvas page in
    # editor/ in the app's assets).
    target_compile_definitions(h4 PRIVATE H4_EDITOR=1)
    set_target_properties(h4 PROPERTIES OUTPUT_NAME main)
    target_link_libraries(h4 PRIVATE log android ${H4_INNOEXTRACT} ${H4_LZMA} z)
    # ffmpeg's arm64 assembly addresses its tables directly (adrp): with the static ffmpeg in a
    # shared library, its symbols must bind inside it.
    target_link_options(h4 PRIVATE "LINKER:-Bsymbolic")
  elseif(H4_OHOS_APP)
    # SDL's OpenHarmony app shell loads libmain.so and calls its SDL_main (SDL_main.h) in a thread.
    add_library(h4 SHARED ${_h4_sources} src/install/platform_ohos.cpp
                $<TARGET_OBJECTS:h4_lifted>)
    set_target_properties(h4 PROPERTIES OUTPUT_NAME main)
    target_compile_definitions(h4 PRIVATE H4_OHOS_APP=1)
    target_link_libraries(h4 PRIVATE dl pthread ${H4_INNOEXTRACT} ${H4_LZMA} z)
    target_link_options(h4 PRIVATE "LINKER:-Bsymbolic")
  elseif(IOS)
    # A static app: runtime, HLE, SDL3 and ffmpeg all inside (platforms/README.md).
    enable_language(OBJCXX)
    list(APPEND _h4_sources src/ios_safe_area.mm src/install/platform_apple.mm src/menu_button_apple.mm
         src/save_sync_apple.mm)
    set_source_files_properties(src/install/platform_apple.mm src/menu_button_apple.mm src/save_sync_apple.mm
                                PROPERTIES COMPILE_OPTIONS -fobjc-arc)
    add_executable(h4 MACOSX_BUNDLE ${_h4_sources} $<TARGET_OBJECTS:h4_lifted>
                   "${CMAKE_CURRENT_SOURCE_DIR}/../platforms/ios/LaunchScreen.storyboard")
    set(H4_BUNDLE_ID "games.hazzard.heroes4" CACHE STRING
        "iOS bundle identifier (unique per Apple ID for a free account)")
    set(H4_TEAM_ID "" CACHE STRING "Apple development team ID (Xcode > Settings > Accounts)")
    # The app icon (assets/icon/icon.sh: the project's own shield, drawn at build time).
    set(H4_IOS_ASSETS "" CACHE PATH "Assets.xcassets holding AppIcon")
    # The side panels (platforms/wings.sh): <bundle>/wings/*.jpg.
    set(H4_IOS_WINGS "" CACHE PATH "folder of wing images")
    # The licenses (platforms/notices.py): <bundle>/THIRD_PARTY_NOTICES.txt.
    set(H4_IOS_NOTICES "" CACHE FILEPATH "THIRD_PARTY_NOTICES.txt")
    if(H4_IOS_NOTICES)
      target_sources(h4 PRIVATE "${H4_IOS_NOTICES}")
      set_source_files_properties("${H4_IOS_NOTICES}" PROPERTIES MACOSX_PACKAGE_LOCATION Resources)
    endif()
    # The language packs that go in the app (platforms/languages.py): <bundle>/<code>.h4p.
    set(H4_IOS_PACKS_DIR "" CACHE PATH "folder of <code>.h4p")
    if(H4_IOS_PACKS_DIR)
      file(GLOB _h4_packs "${H4_IOS_PACKS_DIR}/*.h4p")
      if(_h4_packs)
        target_sources(h4 PRIVATE ${_h4_packs})
        set_source_files_properties(${_h4_packs} PROPERTIES MACOSX_PACKAGE_LOCATION Resources)
      endif()
    endif()
    if(H4_IOS_WINGS)
      file(GLOB _h4_wings "${H4_IOS_WINGS}/*.jpg" "${H4_IOS_WINGS}/index.txt")
      target_sources(h4 PRIVATE ${_h4_wings})
      set_source_files_properties(${_h4_wings} PROPERTIES MACOSX_PACKAGE_LOCATION Resources/wings)
    endif()
    if(H4_IOS_ASSETS)
      target_sources(h4 PRIVATE "${H4_IOS_ASSETS}")
      set_source_files_properties("${H4_IOS_ASSETS}" PROPERTIES MACOSX_PACKAGE_LOCATION Resources)
      set_target_properties(h4 PROPERTIES XCODE_ATTRIBUTE_ASSETCATALOG_COMPILER_APPICON_NAME AppIcon)
    endif()
    set_target_properties(h4 PROPERTIES
      OUTPUT_NAME "ReHoMM4"
      MACOSX_BUNDLE_INFO_PLIST "${CMAKE_CURRENT_SOURCE_DIR}/../platforms/ios/Info.plist.in"
      MACOSX_BUNDLE_GUI_IDENTIFIER "${H4_BUNDLE_ID}"
      MACOSX_BUNDLE_BUNDLE_NAME "ReHoMM4"
      MACOSX_BUNDLE_SHORT_VERSION_STRING "${H4_VERSION}"
      MACOSX_BUNDLE_BUNDLE_VERSION "${H4_BUILD}"
      RESOURCE "${CMAKE_CURRENT_SOURCE_DIR}/../platforms/ios/LaunchScreen.storyboard"
      XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "${H4_BUNDLE_ID}"
      XCODE_ATTRIBUTE_DEVELOPMENT_TEAM "${H4_TEAM_ID}"
      XCODE_ATTRIBUTE_CODE_SIGN_STYLE Automatic
      XCODE_ATTRIBUTE_CODE_SIGN_IDENTITY "Apple Development"
      XCODE_ATTRIBUTE_TARGETED_DEVICE_FAMILY "1,2"
      XCODE_ATTRIBUTE_CODE_SIGN_ENTITLEMENTS "${CMAKE_CURRENT_SOURCE_DIR}/../platforms/ios/h4.entitlements"
      XCODE_ATTRIBUTE_ENABLE_BITCODE NO)
    target_link_libraries(h4 PRIVATE "-framework UIKit" "-framework Metal" "-framework QuartzCore"
      "-framework AVFoundation" "-framework AudioToolbox" "-framework CoreAudio"
      "-framework CoreMotion" "-framework CoreHaptics" "-framework GameController"
      "-framework CoreBluetooth" "-framework CoreGraphics" "-framework Foundation"
      "-framework IOKit" "-framework UniformTypeIdentifiers" "-framework OpenGLES"
      "-framework CoreFoundation" "-framework Security" "-framework VideoToolbox"
      "-framework WebKit" ${H4_INNOEXTRACT} ${H4_LZMA} z bz2 iconv)
  else()
    # The plain build (no installer: the game folder is given with --game-dir or
    # H4_GAME_DIR, e.g. a mod's). window_mode.cpp keeps the interface's own
    # functions complete; the app-only parts (installer, save sync, settings UI)
    # stay out.
    add_executable(h4 ${_h4_sources} src/window_mode.cpp src/intro.cpp $<TARGET_OBJECTS:h4_lifted>)
    # Started from the desktop the program must not leave a console behind it;
    # the port writes its log file itself (main.cpp), so stderr is not needed.
    if(WIN32)
      set_target_properties(h4 PROPERTIES WIN32_EXECUTABLE TRUE)
    endif()
  endif()
  recomp_link_hle(h4 ${_h4_libs})
  if(WIN32)
    target_link_libraries(h4 PRIVATE ws2_32)
  endif()
  target_link_libraries(h4 PRIVATE ${H4_ZLIB})  # the generator's maps are gzipped
  if(ANDROID OR IOS OR H4_DESKTOP_APP OR H4_WINDOWS_APP OR H4_SWITCH_APP OR H4_OHOS_APP)
    target_include_directories(h4 PRIVATE src ${H4_INNOEXTRACT_INCLUDE})
    # The translations (platforms/languages.py): the list the app starts with, and where the
    # latest release's list is (checked at every start).
    set(H4_LANGUAGES_INC "" CACHE FILEPATH "languages.inc")
    set(H4_TRANSLATIONS_URL "" CACHE STRING "the translations' languages.json")
    if(H4_TRANSLATIONS_URL)
      target_compile_definitions(h4 PRIVATE H4_TRANSLATIONS_URL="${H4_TRANSLATIONS_URL}")
    endif()
    if(H4_LANGUAGES_INC)
      target_compile_definitions(h4 PRIVATE H4_LANGUAGES_INC="${H4_LANGUAGES_INC}")
      set_property(SOURCE src/language.cpp APPEND PROPERTY OBJECT_DEPENDS "${H4_LANGUAGES_INC}")
    endif()
  endif()
  # The app's words in the game's languages (src/ui_text.h): h4/ui_text/*.json built in.
  include(cmake/ui_text.cmake)
  h4_ui_text(h4)
  # The main menu's banners' art (src/app_ui/ui.cpp): the title menu's scroll ribbon and the
  # map editor's and settings' emblems built in.
  include(cmake/menu_art.cmake)
  h4_menu_art(h4)
  if(ANDROID OR IOS OR H4_DESKTOP_APP OR H4_WINDOWS_APP OR H4_SWITCH_APP OR H4_OHOS_APP)
    # The settings' own fonts (src/app_ui/text.h): h4/fonts/*.ttf built in, drawn with stb_truetype.
    include(cmake/ui_fonts.cmake)
    h4_ui_fonts(h4)
    # The import page's backdrop (src/install/installer.cpp): the bestiary collage built in.
    include(cmake/install_bg.cmake)
    h4_install_bg(h4)
  endif()
  # Our HLE handlers (hle_extra.cpp, ...) override the runtime's in any link order.
  target_compile_definitions(h4 PRIVATE RECOMP_HLE_PRIORITY=1)
  # The app's version (../VERSION), for the update check where no bundle says it (Linux).
  target_compile_definitions(h4 PRIVATE H4_VERSION_STRING="${H4_VERSION}")
  set_target_properties(h4 PROPERTIES ENABLE_EXPORTS ON)  # symbol names in fault backtraces
endif()
