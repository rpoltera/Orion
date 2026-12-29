' Direct play, the viewer's own choice for this TV: the file's picture as it is when the TV
' can show it (auto), always (force), or never. Kept until it is changed.

function directPlayWays() as Object
    return [
        { id: "auto", name: "Auto" }
        { id: "force", name: "Force direct play" }
        { id: "never", name: "No direct play" }
    ]
end function

function savedDirectPlay() as String
    saved = CreateObject("roRegistrySection", "Orion").Read("directPlay")
    for each way in directPlayWays()
        if way.id = saved then return saved
    end for
    return "auto"
end function

function directPlayName() as String
    for each way in directPlayWays()
        if way.id = m.directPlay then return way.name
    end for
    return ""
end function

function directPlayMenu() as Object
    rows = []
    for each way in directPlayWays()
        rows.Push(choiceRow(way.name, "directPlay", way.id, way.id = m.directPlay))
    end for
    return { title: "Direct Play", rows: rows }
end function

' A quality picked before belongs to the old choice, so Orion picks again.
sub chooseDirectPlay(way as String, already as Boolean)
    m.panelMenus.Pop()
    if not already then
        m.directPlay = way
        registry = CreateObject("roRegistrySection", "Orion")
        registry.Write("directPlay", way)
        registry.Flush()
    end if
    watching = m.video.visible and m.playing <> invalid
    if watching then
        closeSettingsPage()
        if already then return
        m.playing.ask = "best"
        replayFromHere()
        return
    end if
    if not already and m.movie <> invalid then
        m.movie.ask = "best"
        requestMovieDetails()
    end if
    showPanel()
end sub

' What to tell the viewer when a video fails.
function playbackFailure() as String
    if m.playing <> invalid and m.directPlay = "force" and m.playing.quality = "original" then
        picture = ""
        if m.playing.picture <> "" then picture = ": " + m.playing.picture
        return "This TV can't play this file as it is" + picture + ". Set Direct Play to Auto in the settings and Orion will convert it."
    end if
    return "Playback error (" + m.video.errorCode.ToStr() + "): " + m.video.errorMsg
end function
