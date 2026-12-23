; The installer for people who just want the client. Built by `pnpm construct installer`.
; Installs for the current user only, so it never asks for administrator rights.

#define AppExe "Construct.exe"

[Setup]
AppId={{6E0B8A0C-3B7B-4C0B-9C35-7F2D3D1F5A11}
AppName=Construct
AppVersion={#Version}
AppVerName=Construct
AppPublisher=HerrDextro
AppPublisherURL=https://github.com/HerrDextro/construct
DefaultDirName={localappdata}\Programs\Construct
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
; Nothing to decide: it opens, installs and starts.
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableFinishedPage=yes
CloseApplications=force
RestartApplications=no
; Construct is started from here, and would inherit this. pnpm's folder links then fail with "untrusted mount point".
RedirectionGuard=no
WizardStyle=modern dynamic
VersionInfoVersion={#Version}
SetupIconFile={#Source}\construct\shell\construct.ico
UninstallDisplayIcon={app}\{#AppExe}
OutputDir={#Output}
OutputBaseFilename=ConstructSetup
Compression=lzma2
SolidCompression=yes

[Files]
Source: "{#App}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "{#Source}\LICENSE-AGPL-3.0"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion

[InstallDelete]
; Files of an older client that the new one no longer has.
Type: filesandordirs; Name: "{app}\web"

[Icons]
Name: "{autoprograms}\Construct"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\Construct"; Filename: "{app}\{#AppExe}"

[Run]
Filename: "{app}\{#AppExe}"; Parameters: "{code:StartParameters}"; Flags: nowait

[Code]
{ An update that nobody asked for starts Construct in the tray again if it was there. See Updater.cs. }
function StartParameters(Param: String): String;
begin
  if ExpandConstant('{param:BACKGROUND|0}') = '1' then
    Result := '--background';
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Data: String;
begin
  if Step = usPostUninstall then
    RegDeleteValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Construct');
  Data := ExpandConstant('{localappdata}\Construct');
  if (Step = usPostUninstall) and not UninstallSilent and DirExists(Data) then
    if MsgBox('Also delete your Construct data? That signs you out on this PC and removes the workshop with any features you added.',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(Data, True, True, True);
end;
