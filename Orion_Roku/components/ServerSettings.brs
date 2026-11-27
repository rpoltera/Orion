sub initServerSettings()
    m.settingsPage = m.top.findNode("settingsPage")
    m.settingsAddress = m.top.findNode("settingsAddress")
    m.settingsMessage = m.top.findNode("settingsMessage")
    m.settingsButtons = m.top.findNode("settingsButtons")
    m.settingsButtons.observeField("buttonSelected", "onSettingsButton")
    m.connectionTask = invalid
    m.pendingServer = ""
    m.savePendingServer = false
end sub

sub openSettingsDialog()
    stopPreview()
    hideFocusPopup()
    m.settingsPage.visible = true
    address = normalizeServer(m.top.serverUrl)
    if address = "" then address = "No server configured"
    m.settingsAddress.text = "Server: " + address
    registry = CreateObject("roRegistrySection", "Orion")
    email = registry.Read("accountEmail")
    if email <> "" then m.settingsMessage.text = "Signed-in email: " + email
    level = "Volume leveling: Off"
    if m.volumeLeveling then level = "Volume leveling: On"
    m.settingsButtons.buttons = ["Edit server address", "Test connection", level, "Back"]
    m.settingsButtons.setFocus(true)
end sub

sub stopConnectionCheck()
    if m.connectionTask <> invalid then
        m.connectionTask.unobserveField("payload")
        m.connectionTask.unobserveField("error")
        m.connectionTask.control = "STOP"
        m.connectionTask = invalid
    end if
end sub

sub closeSettingsPage()
    stopConnectionCheck()
    m.settingsPage.visible = false
    if m.shelfContent = invalid then
        showNavigationMenu()
    else
        focusLibraryShelf()
    end if
end sub

sub onSettingsButton(event as Object)
    if event = invalid then return
    selected = event.getData()
    if selected = 0 then
        stopConnectionCheck()
        openServerDialog()
    else if selected = 1 then
        beginConnectionCheck(normalizeServer(m.top.serverUrl), false)
    else if selected = 2 then
        m.volumeLeveling = not m.volumeLeveling
        registry = CreateObject("roRegistrySection", "Orion")
        value = "off"
        if m.volumeLeveling then value = "on"
        registry.Write("volumeLeveling", value)
        registry.Flush()
        openSettingsDialog()
    else
        closeSettingsPage()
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
        m.settingsMessage.text = "Address: " + server + Chr(10) + problem
        return
    end if
    m.pendingServer = server
    m.savePendingServer = saveAddress
    m.settingsMessage.text = "Checking " + server + "..."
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
    m.settingsMessage.text = "Address: " + m.pendingServer + Chr(10) + message + " Your saved server has not changed."
end sub

sub onConnectionChecked()
    if m.connectionTask = invalid then return
    if m.connectionTask.payload = "" then return
    stopConnectionCheck()
    if not m.savePendingServer then
        m.settingsMessage.text = "Connected to Orion successfully."
        return
    end if
    server = m.pendingServer
    registry = CreateObject("roRegistrySection", "Orion")
    if server <> normalizeServer(m.top.serverUrl) then
        registry.Delete("userToken")
        registry.Delete("accountEmail")
        registry.Delete("accountEmailProfile")
        m.token = ""
    end if
    registry.Write("serverSetupVersion", "1")
    registry.Write("serverUrl", server)
    registry.Flush()
    if m.loader <> invalid then
        m.loader.unobserveField("payload")
        m.loader.unobserveField("error")
        m.loader.control = "STOP"
    end if
    m.settingsPage.visible = false
    m.lastLoadedServer = server
    m.top.setFocus(true)
    m.top.serverUrl = server
    loadCurrentServer()
end sub
