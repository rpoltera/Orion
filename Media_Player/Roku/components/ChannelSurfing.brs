' Up and Down while a channel plays: the next and the previous channel of the guide. A card names
' the channel at once. Orion is asked for it only when the remote rests, so the channels passed on
' the way are left alone, and the old channel plays on until the new one is there.

sub initChannelSurfing()
    for each id in ["surfCard", "surfNumber", "surfName", "surfShow", "surfState", "surfRest", "surfCardDone"]
        m[id] = m.top.findNode(id)
    end for
    m.surfRest.observeField("fire", "tuneToCard")
    m.surfCardDone.observeField("fire", "hideSurfCard")
    ' What the guide shows; without the guide it is asked for at the first press.
    m.lineup = invalid
    m.lineupTask = invalid
    m.surfTask = invalid
    m.surfSteps = 0
end sub

' The id of the channel that plays, or "".
function channelOnScreen() as String
    if not m.video.visible or m.video.content = invalid then return ""
    return m.video.content.id
end function

function channelKey(key as String) as Boolean
    way = { up: 1, channelup: 1, down: -1, channeldown: -1 }[LCase(key)]
    if way = invalid or channelOnScreen() = "" then return false
    changeChannel(way)
    return true
end function

sub changeChannel(way as Integer)
    dropSurfTask()
    m.surfRest.control = "stop"
    m.surfSteps = m.surfSteps + way
    if lineupIsKnown() then showSurfCard() else requestLineup()
end sub

' ── The channels in the order of the guide ──────────────────────────────────
' The listings cover eight hours.
function lineupIsKnown() as Boolean
    if m.lineup = invalid then return false
    return CreateObject("roDateTime").AsSeconds() < m.lineup.startAt + 8 * 3600
end function

sub requestLineup()
    if m.lineupTask <> invalid then return
    m.lineupTask = newTask("guide", "")
    m.lineupTask.observeField("payload", "onLineup")
    m.lineupTask.observeField("error", "onLineupFailed")
    m.lineupTask.control = "RUN"
end sub

sub onLineup(event as Object)
    if m.lineupTask = invalid or not m.lineupTask.isSameNode(event.getRoSGNode()) then return
    m.lineup = ParseJson(event.getData())
    dropLineupTask()
    if m.lineup <> invalid then showSurfCard()
end sub

sub onLineupFailed(event as Object)
    if m.lineupTask = invalid or not m.lineupTask.isSameNode(event.getRoSGNode()) then return
    dropLineupTask()
    m.surfSteps = 0
end sub

' The channel so many steps away from the one that plays; after the last comes the first.
function surfTarget() as Dynamic
    channels = m.lineup.channels
    count = channels.Count()
    if count = 0 then return invalid
    place = 0
    for index = 0 to count - 1
        if channels[index].id = channelOnScreen() then place = index
    end for
    return channels[((place + m.surfSteps) mod count + count) mod count]
end function

' ── The card ────────────────────────────────────────────────────────────────
sub showSurfCard()
    channel = surfTarget()
    if channel = invalid then
        m.surfSteps = 0
        return
    end if
    m.surfNumber.text = channel.number
    m.surfName.text = channel.name
    m.surfState.text = ""
    m.surfShow.text = ""
    show = showAt(m.lineup.programs[channel.id], CreateObject("roDateTime").AsSeconds())
    if show <> invalid then
        m.surfShow.text = nameOfShow(show)
        if stringValue(show, "episode") <> "" then m.surfShow.text = m.surfShow.text + "  ·  " + show.episode
    end if
    m.surfCard.visible = true
    m.surfCardDone.control = "stop"
    m.surfRest.control = "start"
end sub

' It stays for a few seconds more.
sub leaveSurfCard()
    m.surfSteps = 0
    m.surfState.text = ""
    m.surfCardDone.control = "start"
end sub

sub hideSurfCard()
    m.surfCard.visible = false
end sub

' ── Changing over ───────────────────────────────────────────────────────────
sub tuneToCard()
    channel = surfTarget()
    if channel.id = channelOnScreen() then
        leaveSurfCard()
        return
    end if
    m.surfState.text = "Opening"
    m.surfTask = newTask("channelPlay", channel.id)
    m.surfTask.observeField("payload", "onSurfTuned")
    m.surfTask.observeField("error", "onSurfFailed")
    m.surfTask.control = "RUN"
end sub

sub onSurfTuned(event as Object)
    if m.surfTask = invalid or not m.surfTask.isSameNode(event.getRoSGNode()) then return
    data = ParseJson(event.getData())
    dropSurfTask()
    m.pendingPlaybackTitle = m.surfName.text
    m.video.control = "stop"
    beginHlsPlayback(data)
    leaveSurfCard()
end sub

' The channel that was on stays on.
sub onSurfFailed(event as Object)
    if m.surfTask = invalid or not m.surfTask.isSameNode(event.getRoSGNode()) then return
    failure = m.surfTask.error
    screen = m.surfTask.watchScreen
    dropSurfTask()
    if screen <> invalid then
        closeVideo()
        showWatchScreen(screen)
        return
    end if
    m.surfShow.text = failure
    leaveSurfCard()
end sub

sub dropSurfTask()
    if m.surfTask <> invalid then m.surfTask.unobserveField("error")
    dropTask(m.surfTask)
    m.surfTask = invalid
end sub

sub dropLineupTask()
    if m.lineupTask <> invalid then m.lineupTask.unobserveField("error")
    dropTask(m.lineupTask)
    m.lineupTask = invalid
end sub

' Called as the video closes. The guide goes to the channel that was on.
sub endChannelSurfing()
    if channelOnScreen() <> "" then m.liveGuide.channel = channelOnScreen()
    dropSurfTask()
    dropLineupTask()
    m.surfRest.control = "stop"
    m.surfCardDone.control = "stop"
    m.surfSteps = 0
    hideSurfCard()
end sub
