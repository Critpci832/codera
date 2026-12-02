; CODERA installer customisations (included by electron-builder's NSIS template).
!define MUI_FINISHPAGE_RUN_TEXT "Launch CODERA"
!define MUI_WELCOMEPAGE_TITLE "Welcome to CODERA"
!define MUI_WELCOMEPAGE_TEXT "This will install CODERA, a desktop coding school with structured courses, a real code editor and built-in code execution.$\r$\n$\r$\nNo compilers, IDEs or PATH changes are needed: JavaScript, TypeScript, SQL and HTML/CSS work immediately, and other languages are downloaded only when you choose them.$\r$\n$\r$\nClick Next to continue."

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  Var DesktopShortcutCheckbox
  Var CreateDesktopShortcut

  !macro customInit
    StrCpy $CreateDesktopShortcut "1"
  !macroend

  !macro customWelcomePage
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  ; Optional desktop shortcut, chosen after picking the install folder.
  !macro customPageAfterChangeDir
    Page custom ShortcutPageCreate ShortcutPageLeave
    Function ShortcutPageCreate
      !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose where CODERA should appear."
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateLabel} 0 0 100% 24u "CODERA will be added to the Start menu. You can also add a shortcut to your desktop."
      Pop $0
      ${NSD_CreateCheckbox} 0 34u 100% 12u "Create a &desktop shortcut"
      Pop $DesktopShortcutCheckbox
      ${If} $CreateDesktopShortcut == "1"
        ${NSD_Check} $DesktopShortcutCheckbox
      ${EndIf}
      nsDialogs::Show
    FunctionEnd
    Function ShortcutPageLeave
      ${NSD_GetState} $DesktopShortcutCheckbox $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $CreateDesktopShortcut "1"
      ${Else}
        StrCpy $CreateDesktopShortcut "0"
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customInstall
    ${If} $CreateDesktopShortcut == "1"
      CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    ${EndIf}
  !macroend
!endif

!macro customUnInstall
  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"
!macroend
