' Plays a title in its original quality whenever this TV can, and steps down
' by itself when the TV cannot show it or the connection cannot keep up.

' Longer than this, three times over, and the stream is too big for the connection.
function stallSeconds() as Integer
    return 4
end function

sub startVideoPlayback(item as Object)
    startVideoAt(item, 0, noChoices())
end sub

' choices: what the viewer asked for on the title's page.
sub startVideoAt(item as Object, from as Integer, choices as Object)
    stopPreview()
    hideFocusPopup()
    if item.mediaId = "" then
        m.status.text = "This item is missing its Orion media id."
        return
    end if
    m.pendingPlaybackTitle = item.title
    m.playing = noChoices()
    m.playing.Append({ mediaId: item.mediaId, ask: choices.ask, askAudio: choices.askAudio, askSubtitle: choices.askSubtitle, quality: "", kind: "", from: from, startedAt: from, stalls: 0, started: false, clock: invalid, length: 0, nextUp: invalid, autoplayNext: true, shuffled: invalid, marks: invalid })
    requestVideo()
end sub

sub requestVideo()
    m.status.text = "Preparing " + m.pendingPlaybackTitle + "..."
    cancelLoader()
    m.loader = CreateObject("roSGNode", "OrionLoadTask")
    m.loader.serverUrl = normalizeServer(m.top.serverUrl)
    m.loader.mode = "play"
    m.loader.volumeLeveling = m.volumeLeveling
    m.loader.mediaId = m.playing.mediaId
    m.loader.quality = m.playing.ask
    m.loader.direct = m.directPlay
    m.loader.startAt = m.playing.from
    m.loader.audio = m.playing.askAudio
    m.loader.subtitle = m.playing.askSubtitle
    m.loader.cannotPlay = cannotPlay()
    m.loader.token = m.token
    ' A title that is already on counts the trailers in front of it; Orion works out the place in the film.
    m.loader.party = ""
    if inParty() then m.loader.party = "&together=1"
    if m.partyWanted then m.loader.party = "&together=1&clock=1"
    m.loader.observeField("payload", "onLibraryLoaded")
    m.loader.observeField("error", "onLibraryError")
    m.loader.control = "RUN"
    if not m.musicVideoStarting then beginWait("play", m.pendingPlaybackTitle, invalid)
end sub

' Called for every change of the player's state. Returns true when a lower quality is on its way.
function watchQuality(state as String) as Boolean
    if m.playing = invalid then return false
    if state = "error" then return stepDown(true)
    if state = "buffering" and m.playing.started then
        m.playing.clock = CreateObject("roTimespan")
        m.playing.clock.Mark()
    else if state = "playing" then
        m.playing.started = true
        if m.playing.clock <> invalid and m.playing.clock.TotalSeconds() >= stallSeconds() then m.playing.stalls = m.playing.stalls + 1
        m.playing.clock = invalid
        if m.playing.stalls >= 3 then return stepDown(false)
    end if
    return false
end function

function stepDown(failed as Boolean) as Boolean
    if m.directPlay = "force" then return false
    lower = { "original": "1080p", "1080p": "720p", "720p": "480p" }
    nextQuality = lower[m.playing.quality]
    if nextQuality = invalid then return false
    if failed and m.playing.quality = "original" and not m.playing.started then
        nextQuality = "720p"
        ' Every Roku shows ordinary H.264. Other kinds are skipped from now on when the TV rejects them.
        if m.playing.kind <> "h264" and (m.video.errorCode = -5 or m.video.errorCode = -3) then
            rememberCannotPlay(m.playing.kind)
            nextQuality = "best"
        end if
    end if
    print "[Orion Playback] "; m.playing.quality; " to "; nextQuality; " failed="; failed; " code="; m.video.errorCode
    m.playing.ask = nextQuality
    replayFromHere()
    return true
end function

' Asks Orion for the same title again, from the moment now on screen.
sub replayFromHere()
    replayFrom(m.playing.from + Int(m.video.position))
end sub

sub replayFrom(moment as Integer)
    m.playing.from = moment
    m.playing.startedAt = moment
    m.playing.stalls = 0
    m.playing.started = false
    m.playing.clock = invalid
    stopShowing()
    requestVideo()
    showWait()
end sub

sub stopShowing()
    hidePlayerPrompts()
    m.video.visible = false
    m.video.control = "stop"
    m.video.content = invalid
end sub

' Kept per app version, so an update tries again.
function cannotPlay() as String
    saved = ParseJson(CreateObject("roRegistrySection", "Orion").Read("cannotPlay"))
    if saved = invalid or saved.version <> CreateObject("roAppInfo").GetVersion() then return ""
    return saved.kinds
end function

sub rememberCannotPlay(kind as String)
    kinds = cannotPlay()
    if kinds <> "" then kinds = kinds + ","
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Write("cannotPlay", FormatJson({ version: CreateObject("roAppInfo").GetVersion(), kinds: kinds + kind }))
    registry.Flush()
end sub
