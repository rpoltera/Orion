' Watch times: Orion decides when this TV may play. The TV warns before the time is
' over, ends the video, and shows the screen the admin chose until it may play again.

sub initWatchTime()
    m.watchNotice = m.top.findNode("watchNotice")
    m.watchNoticeLabel = m.top.findNode("watchNoticeLabel")
    m.watchNoticeDone = m.top.findNode("watchNoticeDone")
    m.watchNoticeDone.observeField("fire", "hideWatchNotice")
    m.watchTick = m.top.findNode("watchTick")
    m.watchTick.observeField("fire", "onWatchTick")
    m.watchTick.control = "start"
    m.watchScreen = m.top.findNode("watchScreen")
    m.top.findNode("watchTitle").font.size = 54
    m.closedScreen = invalid
    m.watchTask = invalid
    m.warnedAt = 0
end sub

' Minutes left at which the TV says so, the last one first.
function watchWarnings() as Object
    return [1, 5, 10]
end function

sub onWatchTick()
    if m.video.visible or m.watchScreen.visible then
        askWatchTime()
    else
        m.warnedAt = 0
    end if
end sub

sub askWatchTime()
    dropTask(m.watchTask)
    m.watchTask = newTask("watchTime", "")
    m.watchTask.observeField("payload", "onWatchTime")
    m.watchTask.control = "RUN"
end sub

sub onWatchTime(event as Object)
    if m.watchTask = invalid or not m.watchTask.isSameNode(event.getRoSGNode()) then return
    state = ParseJson(event.getData())
    if state = invalid then return
    if state.open = false then
        endWatchTime(state)
    else if m.watchScreen.visible then
        hideWatchScreen()
    else if m.video.visible and state.minutesLeft <> invalid then
        warnWatchTime(state.minutesLeft, state.message)
    end if
end sub

sub warnWatchTime(minutes as Integer, message as String)
    for each mark in watchWarnings()
        if minutes <= mark then
            if m.warnedAt = mark then return
            m.warnedAt = mark
            showNotice(message)
            return
        end if
    end for
    m.warnedAt = 0
end sub

' A line over what plays, for a few seconds.
sub showNotice(message as String)
    m.watchNoticeLabel.text = message
    m.watchNotice.visible = true
    m.watchNoticeDone.control = "stop"
    m.watchNoticeDone.control = "start"
end sub

sub hideWatchNotice()
    m.watchNotice.visible = false
end sub

sub endWatchTime(state as Object)
    hideWatchNotice()
    m.warnedAt = 0
    if m.video.visible then closeVideo()
    dismissPlaybackError()
    screen = state.screen
    if screen = invalid then screen = { title: "Watch time", text: state.message }
    showWatchScreen(screen)
end sub

' ── The screen when the time is over ────────────────────────────────────────
sub showWatchScreen(screen as Object)
    m.status.visible = false
    m.top.findNode("watchPicture").uri = imageUrl(stringValue(screen, "picture"))
    m.top.findNode("watchTitle").text = stringValue(screen, "title")
    m.top.findNode("watchText").text = stringValue(screen, "text")
    m.top.findNode("watchAgain").text = stringValue(screen, "again")
    if m.watchScreen.visible then return
    m.watchScreen.visible = true
    m.top.setFocus(true)
end sub

sub hideWatchScreen()
    m.watchScreen.visible = false
    m.top.findNode("watchPicture").uri = ""
end sub

function watchScreenKey(key as String) as Boolean
    if not m.watchScreen.visible then return false
    if key = "back" or LCase(key) = "ok" or key = "play" then hideWatchScreen()
    return true
end function
