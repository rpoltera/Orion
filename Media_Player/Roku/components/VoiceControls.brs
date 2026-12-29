' "Pause", "skip ahead 30 seconds", "start over", "next episode": what is said into the
' remote while something plays. Roku sends each one here by name and tells the viewer
' what the answer means. "unhandled" leaves it to Roku, which does fast forward, rewind
' and replay itself.
function spokenCommand(request as Object) as String
    command = LCase(stringValue(request, "command"))
    print "[Orion Voice] command="; command
    if not m.video.visible then return "error.no-media"
    if command = "pause" or command = "stop" then return spokenPause()
    if command = "play" or command = "resume" then return spokenPlay()
    if command = "seek" then
        seconds = intValue(request, "duration")
        if LCase(stringValue(request, "direction")) = "backward" then seconds = -seconds
        return spokenSkip(seconds)
    end if
    if command = "startover" then return spokenStartOver()
    if command = "next" then return spokenNext()
    return "unhandled"
end function

function spokenPause() as String
    if m.video.state = "paused" then return "error.redundant"
    m.pausedClock = CreateObject("roTimespan")
    m.pausedClock.Mark()
    m.video.control = "pause"
    return "success"
end function

function spokenPlay() as String
    if m.bellPaused then
        doorbellKey("play")
    else if m.musicActive and (m.musicEnded or m.video.state = "error") then
        playMusicIndex(m.musicIndex)
    else if m.video.state = "paused" then
        away = 0
        if m.pausedClock <> invalid then away = m.pausedClock.TotalSeconds()
        carryOn(away)
    else
        return "error.redundant"
    end if
    m.pausedClock = invalid
    return "success"
end function

function spokenSkip(seconds as Integer) as String
    if watchingLive() then return "error.live"
    return goToMoment(shownFrom() + Int(m.video.position) + seconds)
end function

function spokenStartOver() as String
    if watchingLive() then return "error.live"
    goToMoment(0)
    return "success"
end function

' The next channel, the next song, the next music video, or the next episode.
function spokenNext() as String
    if channelOnScreen() <> "" then
        changeChannel(1)
        return "success"
    end if
    if watchingLive() then return "error.live"
    if m.musicActive then
        if moveMusic(1) then return "success"
        return "error.no-media"
    end if
    if startNextMusicVideo() then
        m.video.control = "stop"
        return "success"
    end if
    if m.playing = invalid or m.playing.nextUp = invalid then return "error.no-media"
    playNextEpisode()
    return "success"
end function

' A title that was resumed is sent from that moment on, and Orion may still be
' preparing what comes later. Anything outside what the TV has is asked for again.
function goToMoment(moment as Integer) as String
    answer = "success"
    if moment <= 0 then
        moment = 0
        answer = "success.seek-start"
    end if
    from = shownFrom()
    ready = from + Int(m.video.duration) - 10
    last = ready
    if m.playing <> invalid and m.playing.length > 0 then last = m.playing.length - 10
    if moment > last and moment > 0 then
        answer = "success.seek-end"
        moment = last
        ' Already at the very end: skipping ahead must never go back.
        if moment <= from + Int(m.video.position) then return answer
    end if
    if moment >= from and (moment <= ready or moment = 0) then
        m.video.seek = moment - from
    else
        replayFrom(moment)
    end if
    return answer
end function

' Where in the title the video now on screen begins.
function shownFrom() as Integer
    if m.playing = invalid then return 0
    return m.playing.from
end function

function watchingLive() as Boolean
    content = m.video.content
    if content = invalid then return false
    if GetInterface(content.live, "ifBoolean") <> invalid and content.live then return true
    return Instr(1, content.url, "/api/roku/iptv/") > 0
end function

' Only about half a minute of a live channel is kept: after longer, tune in again at the live point.
sub carryOn(awaySeconds as Integer)
    if watchingLive() and awaySeconds > 20 then
        content = m.video.content
        m.video.control = "stop"
        m.video.content = content
        m.video.control = "play"
    else
        m.video.control = "resume"
    end if
end sub
