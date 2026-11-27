sub initStartupAnimation()
    m.startupActive = true
    m.startupStarted = false
    m.startupLoadWaiting = false
    m.startupPendingPayload = false
    m.startupPendingError = false
    m.startupOverlay = m.top.findNode("startupOverlay")
    appInfo = CreateObject("roAppInfo")
    versionLabel = m.top.findNode("startupVersion")
    versionLabel.text = "v" + appInfo.GetVersion()
    m.startupAnimation = m.top.findNode("startupAnimation")
    m.startupTimeout = m.top.findNode("startupTimeout")
    m.startupImages = [
        m.top.findNode("startupBackground")
        m.top.findNode("startupLight")
        m.top.findNode("startupGlow")
        m.top.findNode("startupTitle")
    ]
    for each poster in m.startupImages
        poster.observeField("loadStatus", "startStartupAnimation")
    end for
    m.startupAnimation.observeField("state", "onStartupAnimationState")
    m.startupTimeout.observeField("fire", "finishStartupAnimation")
end sub

sub startStartupAnimation()
    if m.startupActive <> true or m.startupStarted = true then return
    if m.top.startupReady <> true then return
    ' The watchdog covers image failure/loading as well as animation completion.
    if m.startupLoadWaiting <> true then
        m.startupLoadWaiting = true
        m.startupTimeout.control = "start"
    end if
    for each poster in m.startupImages
        if poster.loadStatus = "failed" then
            print "[Orion Startup] Artwork failed; continuing to app."
            finishStartupAnimation()
            return
        end if
        if poster.loadStatus <> "ready" then return
    end for
    m.startupStarted = true
    m.startupAnimation.control = "start"
    m.startupTimeout.control = "stop"
    m.startupTimeout.control = "start"
end sub

sub onStartupAnimationState()
    if m.startupStarted = true and m.startupAnimation.state = "stopped" then finishStartupAnimation()
end sub

sub finishStartupAnimation()
    if m.startupActive <> true then return
    m.startupActive = false
    m.startupAnimation.control = "stop"
    m.startupTimeout.control = "stop"
    for each poster in m.startupImages
        poster.unobserveField("loadStatus")
    end for
    m.startupImages = []
    m.startupOverlay.visible = false
    ' Release startup textures after use, rather than keeping them during playback.
    m.startupOverlay.removeChildrenIndex(m.startupOverlay.getChildCount(), 0)
    if normalizeServer(m.top.serverUrl) = "" then
        openServerDialog()
    else if m.startupPendingError = true then
        onLibraryError(invalid)
    else if m.startupPendingPayload = true then
        onLibraryLoaded(invalid)
    end if
end sub
