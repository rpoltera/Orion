sub initServerSettings()
    m.settingsDone = m.top.findNode("settingsDone")
    m.settingsDone.observeField("fire", "closeSettingsPage")
    m.connectionTask = invalid
    m.pendingServer = ""
    m.savePendingServer = false
end sub

sub openSettingsDialog()
    openPanel("app")
    email = CreateObject("roRegistrySection", "Orion").Read("accountEmail")
    if email <> "" then m.settingsPage.message = "Signed-in email: " + email
end sub

function appMenu() as Object
    address = normalizeServer(m.top.serverUrl).Replace("https://", "").Replace("http://", "")
    if address = "" then address = "Not set"
    return { title: "Settings", rows: [
        { name: "Server", value: address, more: true, action: "server" }
        { name: "Test connection", value: "", action: "test" }
        menuRow("Direct Play", directPlayName(), "directPlay", true)
        levelingRow()
        { name: "Watch together", value: "Enter a number", more: true, action: "joinParty" }
    ] }
end function

sub pressAppRow(action as String)
    m.settingsDone.control = "stop"
    if action = "server" then
        stopConnectionCheck()
        openServerDialog()
    else if action = "test" then
        beginConnectionCheck(normalizeServer(m.top.serverUrl), false)
    end if
end sub

sub stopConnectionCheck()
    if m.connectionTask <> invalid then
        m.connectionTask.unobserveField("payload")
        m.connectionTask.unobserveField("error")
        m.connectionTask.control = "STOP"
        m.connectionTask = invalid
    end if
end sub

sub hideSettings()
    stopConnectionCheck()
    m.settingsDone.control = "stop"
    m.settingsPage.visible = false
    m.panelMenus = []
    m.top.setFocus(true)
end sub

sub closeSettingsPage()
    hideSettings()
    if m.video.visible then
        m.video.setFocus(true)
        return
    end if
    ' Nothing loaded yet: opening the library is what the viewer came for.
    nothingLoaded = m.homeContent = invalid and (m.shelfContent = invalid or m.token <> "")
    if nothingLoaded and normalizeServer(m.top.serverUrl) <> "" then
        loadCurrentServer()
    else
        m.waitIntro = ""
        focusCurrentView()
    end if
end sub


function serverAddressError(server as String) as String
    if server = "" then return "Enter an HTTP or HTTPS server address. You can also enter a hostname or IP with its port."
    pattern = "^https?://(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?)(:[0-9]+)?(/[^?#@ ]*)?$"
    if not CreateObject("roRegex", pattern, "i").IsMatch(server) then return "Use a hostname or IP address, with an optional port. Remove spaces, passwords, query strings, and fragments."
    ' Extract the host and port directly; do not split a dotted IP into fields.
    parts = CreateObject("roRegex", "^https?://([^/]+)", "i").Match(server)
    if parts.Count() < 2 then return "The server address is incomplete."
    authority = parts[1]
    portParts = CreateObject("roRegex", ":([0-9]+)$", "").Match(authority)
    if portParts.Count() > 1 then
        portNumber = Val(portParts[1])
        if portNumber < 1 or portNumber > 65535 then return "The port must be between 1 and 65535."
    end if
    ' The connection check verifies that the entered host actually resolves
    ' and answers as Orion before any address is saved.
    return ""
end function

sub beginConnectionCheck(server as String, saveAddress as Boolean)
    stopConnectionCheck()
    openSettingsDialog()
    problem = serverAddressError(server)
    if problem <> "" then
        m.settingsPage.message = "Address: " + server + Chr(10) + problem
        return
    end if
    m.pendingServer = server
    m.savePendingServer = saveAddress
    m.settingsPage.message = "Checking " + server + "..."
    m.connectionTask = CreateObject("roSGNode", "OrionLoadTask")
    m.connectionTask.serverUrl = server
    m.connectionTask.mode = "checkServer"
    ' Never send the current server's login token to a candidate server.
    m.connectionTask.token = ""
    m.connectionTask.observeField("payload", "onConnectionChecked")
    m.connectionTask.observeField("error", "onConnectionCheckError")
    m.connectionTask.control = "RUN"
end sub

sub onConnectionCheckError()
    if m.connectionTask = invalid then return
    message = m.connectionTask.error
    if message = "" then return
    stopConnectionCheck()
    m.settingsPage.message = "Address: " + m.pendingServer + Chr(10) + message + " Your saved server has not changed."
end sub

sub onConnectionChecked()
    if m.connectionTask = invalid then return
    if m.connectionTask.payload = "" then return
    stopConnectionCheck()
    if not m.savePendingServer then
        m.settingsPage.message = "Connected to Orion successfully."
        m.waitIntro = "Connected to Orion"
        m.settingsDone.control = "start"
        return
    end if
    server = m.pendingServer
    registry = CreateObject("roRegistrySection", "Orion")
    if server <> normalizeServer(m.top.serverUrl) then
        registry.Delete("userToken")
        registry.Delete("accountEmail")
        registry.Delete("accountEmailProfile")
        m.token = ""
        m.homeContent = invalid
        m.backStack = []
    end if
    registry.Write("serverSetupVersion", "1")
    registry.Write("serverUrl", server)
    registry.Flush()
    cancelLoader()
    hideSettings()
    setGuideVisible(false)
    m.lastLoadedServer = server
    m.top.serverUrl = server
    m.waitIntro = "Connected to Orion"
    loadCurrentServer()
end sub
