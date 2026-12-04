' Doorbell pop-up: a small picture in the bottom right while a video is on screen.
' If Orion says this TV should pause, the show pauses until the picture goes away
' or someone presses OK or Play.
sub initDoorbell()
    m.bellPopup = m.top.findNode("bellPopup")
    m.bellPictures = [m.top.findNode("bellPictureA"), m.top.findNode("bellPictureB")]
    m.bellLabel = m.top.findNode("bellLabel")
    m.bellHint = m.top.findNode("bellHint")
    m.bellShown = 0
    m.bellPaused = false
    m.bellPauseSeen = false
    m.bellPausedFor = ""
    m.bellClock = CreateObject("roTimespan")
    m.bellPictures[0].observeField("loadStatus", "onDoorbellPicture")
    m.bellPictures[1].observeField("loadStatus", "onDoorbellPicture")
    m.bellTask = CreateObject("roSGNode", "DoorbellTask")
    m.bellTask.serverUrl = m.top.serverUrl
    m.bellTask.observeField("doorbell", "onDoorbellUpdate")
    m.video.observeField("visible", "onDoorbellVideoVisible")
    m.video.observeField("state", "onDoorbellVideoState")
    m.bellTask.control = "RUN"
end sub

sub onDoorbellVideoVisible()
    m.bellTask.serverUrl = m.top.serverUrl
    m.bellTask.watching = m.video.visible
    if not m.video.visible then
        m.bellPaused = false
        hideDoorbell()
    end if
end sub

sub onDoorbellUpdate(event as Object)
    info = event.getData()
    if not m.video.visible then return
    if info.active <> true then
        resumeAfterDoorbell()
        hideDoorbell()
        return
    end if
    m.bellLabel.text = info.label
    ' Pause once for each alert, and only a show that is actually playing.
    if info.pause = true and m.bellPausedFor <> info.id and m.video.state = "playing" then
        m.bellPausedFor = info.id
        pauseForDoorbell()
    end if
    if m.bellPaused then
        m.bellHint.text = "Paused. Press OK to resume."
    else
        m.bellHint.text = info.where
    end if
    if info.picture <> "" then m.bellPictures[1 - m.bellShown].uri = info.picture
    m.bellPopup.visible = true
end sub

' Two posters take turns, so the old picture stays up until the new one has loaded.
sub onDoorbellPicture(event as Object)
    if event.getData() <> "ready" then return
    waiting = m.bellPictures[1 - m.bellShown]
    if not waiting.isSameNode(event.getRoSGNode()) then return
    waiting.opacity = 1.0
    m.bellPictures[m.bellShown].opacity = 0.0
    m.bellShown = 1 - m.bellShown
end sub

sub hideDoorbell()
    m.bellPopup.visible = false
    for each poster in m.bellPictures
        poster.uri = ""
        poster.opacity = 0.0
    end for
    m.bellShown = 0
end sub

sub pauseForDoorbell()
    m.bellPaused = true
    m.bellPauseSeen = false
    m.bellClock.Mark()
    ' The scene takes the remote while paused, so OK reaches us rather than the player.
    m.top.setFocus(true)
    m.video.control = "pause"
end sub

sub resumeAfterDoorbell()
    if not m.bellPaused then return
    m.bellPaused = false
    if not m.video.visible then return
    content = m.video.content
    live = false
    if content <> invalid then
        flag = content.live
        if GetInterface(flag, "ifBoolean") <> invalid then live = flag
        if Instr(1, content.url, "/api/roku/iptv/") > 0 then live = true
    end if
    if live and m.bellClock.TotalSeconds() > 20 then
        ' Only about half a minute of a live channel is kept: tune in again at the live point.
        m.video.control = "stop"
        m.video.content = content
        m.video.control = "play"
    else
        m.video.control = "resume"
    end if
    if m.musicActive then
        m.top.setFocus(true)
    else
        m.video.setFocus(true)
    end if
end sub

' Something else started or resumed the video (the Play button, the next item).
sub onDoorbellVideoState(event as Object)
    if not m.bellPaused then return
    state = event.getData()
    if state = "paused" then
        m.bellPauseSeen = true
    else if state = "playing" and m.bellPauseSeen then
        m.bellPaused = false
        m.bellHint.text = ""
        if not m.musicActive then m.video.setFocus(true)
    else if state = "error" or state = "finished" then
        m.bellPaused = false
    end if
end sub

function doorbellKey(key as String) as Boolean
    if not m.bellPaused then return false
    if LCase(key) <> "ok" and key <> "play" then return false
    resumeAfterDoorbell()
    m.bellHint.text = ""
    return true
end function
