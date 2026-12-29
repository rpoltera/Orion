; Installer of the Orion server. build.ps1 fills the folder "staging" first; the version comes in as /DVersion.
#define Url "http://localhost:3001"

[Setup]
AppId={{6B0C1C5E-7C0B-4B7D-9C53-0F1D2A9E3A41}
AppName=Orion Media Server
AppVersion={#Version}
VersionInfoVersion={#Version}
AppPublisher=Orion
AppPublisherURL=https://github.com/rpoltera/Orion
DefaultDirName={autopf}\Orion Server
DisableProgramGroupPage=yes
DefaultGroupName=Orion Media Server
PrivilegesRequired=admin
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=staging\orion.ico
UninstallDisplayIcon={app}\orion.ico
OutputDir=dist
OutputBaseFilename=orion-server-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[InstallDelete]
Type: filesandordirs; Name: "{app}\App"

[Files]
Source: "staging\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{group}\Orion Media Server"; Filename: "{#Url}"; IconFilename: "{app}\orion.ico"

[Run]
Filename: "{#Url}"; Description: "Open Orion and make your account"; Flags: postinstall shellexec nowait skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\service.ps1"" remove"; Flags: runhidden waituntilterminated; RunOnceId: "service"

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
procedure Note(const Line: String; const Error, FirstLine: Boolean);
begin
  Log(Line);
end;

{ Runs one of Orion's own scripts; what it says goes into the log of the installation. }
function Script(const Name, Words: String): Boolean;
var
  Code: Integer;
begin
  Result := ExecAndLogOutput('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\') + Name + '" ' + Words, '', SW_HIDE, ewWaitUntilTerminated, Code, @Note) and (Code = 0);
end;

{ The files of a running Orion can't be replaced. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\service.ps1')) and not Script('service.ps1', 'stop') then
    Result := 'The Orion that is installed now could not be stopped. Restart Windows and try again.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep <> ssPostInstall then Exit;
  WizardForm.StatusLabel.Caption := 'Getting ffmpeg, which plays and converts video...';
  if not Script('get-ffmpeg.ps1', '') then
    SuppressibleMsgBox('ffmpeg could not be downloaded, and Orion can''t play video without it. Check the internet connection and run this installer again.', mbError, MB_OK, IDOK);
  WizardForm.StatusLabel.Caption := 'Starting Orion...';
  if not Script('service.ps1', 'install') then
    SuppressibleMsgBox('Orion is installed but did not start. Restart Windows; if it still does not start, see ' + ExpandConstant('{commonappdata}\Orion\logs') + '.', mbError, MB_OK, IDOK);
end;
