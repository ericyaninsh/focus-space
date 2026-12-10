#ifndef AppVersion
  #error AppVersion build parameter is required
#endif
#ifndef SourceDir
  #error SourceDir build parameter is required
#endif

[Setup]
AppId=app.focusspace.desktop
AppName=Focus Space
AppVersion={#AppVersion}
AppPublisher=Focus Space
AppPublisherURL=https://ericyaninsh.github.io/focus-space/
DefaultDirName={localappdata}\Programs\Focus Space
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
OutputBaseFilename=Focus-Space-{#AppVersion}-windows-x64-setup
OutputDir=..\outputs\desktop-release
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\Focus Space.exe
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
#if FileExists(AddBackslash(CompilerPath) + "Languages\ChineseSimplified.isl")
Name: "simplifiedchinese"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
#endif

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Focus Space"; Filename: "{app}\Focus Space.exe"; AppUserModelID: "app.focusspace.desktop"; AppUserModelToastActivatorCLSID: "{6ad527e1-8311-4fa6-85ed-c25806376dbc}"

[Run]
Filename: "{app}\Focus Space.exe"; Description: "{cm:LaunchProgram,Focus Space}"; Flags: nowait postinstall skipifsilent
