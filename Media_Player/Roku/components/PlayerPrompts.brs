' What the player offers on top of a movie or an episode: Skip Intro, Next Episode
' during the credits, and the countdown to the next episode when one is over.
' Orion finds where the intro and the credits are and says so on this TV's clock.

' Seconds a button stays, and seconds until the next episode starts.
function promptSeconds() as Integer
    return 10
end function

sub initPlayerPrompts()
    m.prompt = m.top.findNode("playerPrompt")
    m.promptLabel = m.top.findNode("promptLabel")
    m.promptBack = m.top.findNode("promptBack")
    m.promptGlow = m.top.findNode("promptGlow")
    m.promptTimer = m.top.findNode("promptTimer")
    m.promptTimer.observeField("fire", "dismissPrompt")
    m.promptKind = ""
    m.promptOffered = ""
    m.marksTask = invalid
    m.upNext = m.top.findNode("upNext")
    m.upNextTick = m.top.findNode("upNextTick")
    m.upNextTick.observeField("fire", "countToNext")
    m.video.observeField("position", "onPlayerMoment")
end sub

' ── Where the intro and the credits are ─────────────────────────────────────
' Finding them for the first time takes Orion a while; the video does not wait for it.
sub requestMarks()
    if m.playing = invalid or m.playing.marks <> invalid then return
    m.playing.marks = {}
    dropTask(m.marksTask)
    m.marksTask = newTask("markers", m.playing.mediaId)
    m.marksTask.observeField("payload", "onMarks")
    m.marksTask.control = "RUN"
end sub

sub onMarks(event as Object)
    if m.playing = invalid or m.marksTask = invalid then return
    if not m.marksTask.isSameNode(event.getRoSGNode()) then return
    marks = ParseJson(event.getData())
    if marks <> invalid then m.playing.marks = marks
end sub

' What there is to offer at this moment: "intro", "next" or nothing.
function offerAt(moment as Integer) as String
    marks = m.playing.marks
    if marks = invalid then return ""
    if marks.intro <> invalid then
        if moment >= marks.intro.from and moment < marks.intro.to - 2 then return "intro"
    end if
    if marks.credits <> invalid and m.playing.nextUp <> invalid then
        if moment >= marks.credits.from then return "next"
    end if
    return ""
end function

sub onPlayerMoment()
    if m.playing = invalid or not m.video.visible or m.video.state <> "playing" then return
    if m.settingsPage.visible or m.bellPaused then return
    offer = offerAt(shownFrom() + Int(m.video.position))
    if offer = m.promptOffered then return
    m.promptOffered = offer
    hidePrompt()
    if offer = "intro" and stringValue(m.playing.marks, "skipIntro") = "auto" then
        goToMoment(m.playing.marks.intro.to)
    else if offer <> "" then
        showPrompt(offer)
    end if
end sub

' ── The button ──────────────────────────────────────────────────────────────
' The scene takes the remote while it shows, so OK reaches us rather than the player.
sub showPrompt(kind as String)
    m.promptKind = kind
    m.promptLabel.text = "Skip Intro"
    if kind = "next" then m.promptLabel.text = "Next Episode"
    width = Int(m.promptLabel.boundingRect().width) + 56
    m.promptBack.width = width
    m.promptGlow.width = width + 28
    m.prompt.translation = [1208 - width, 588]
    m.prompt.visible = true
    m.promptTimer.control = "start"
    m.top.setFocus(true)
end sub

sub hidePrompt()
    m.promptKind = ""
    m.prompt.visible = false
    m.promptTimer.control = "stop"
end sub

sub dismissPrompt()
    if m.promptKind = "" then return
    hidePrompt()
    if m.video.visible and not m.settingsPage.visible and not m.bellPaused then m.video.setFocus(true)
end sub

' ── The next episode ────────────────────────────────────────────────────────
sub playNextEpisode()
    episode = m.playing.nextUp
    order = m.playing.shuffled
    hideUpNext()
    reportPosition()
    stopShowing()
    playShuffled(episode, order)
    showWait()
end sub

' An episode is over. Returns false when there is nothing to go on with.
' By itself it counts down; with that switched off in Orion it only asks.
function offerNextEpisode() as Boolean
    if m.playing = invalid or m.playing.nextUp = invalid then return false
    hidePrompt()
    nextUp = m.playing.nextUp
    m.top.findNode("upNextArt").uri = imageUrl(stringValue(nextUp, "backdrop"))
    m.top.findNode("upNextTitle").text = firstOf([stringValue(nextUp, "heading"), stringValue(nextUp, "title")])
    m.top.findNode("upNextMeta").text = stringValue(nextUp, "facts")
    m.upNextLeft = 0
    if m.playing.autoplayNext then
        m.upNextLeft = promptSeconds()
        m.upNextTick.control = "start"
    end if
    showUpNextLine()
    m.upNext.visible = true
    m.top.setFocus(true)
    return true
end function

sub showUpNextLine()
    line = "Next episode"
    if m.upNextLeft > 0 then line = "Next episode in " + m.upNextLeft.ToStr()
    m.top.findNode("upNextLine").text = line
end sub

sub countToNext()
    if not m.upNext.visible then return
    m.upNextLeft = m.upNextLeft - 1
    if m.upNextLeft <= 0 then
        playNextEpisode()
    else
        showUpNextLine()
    end if
end sub

sub hideUpNext()
    m.upNextTick.control = "stop"
    m.upNext.visible = false
    m.top.findNode("upNextArt").uri = ""
end sub

' Called as the video closes.
sub hidePlayerPrompts()
    hidePrompt()
    hideUpNext()
    m.promptOffered = ""
    dropTask(m.marksTask)
    m.marksTask = invalid
end sub

' ── The remote ──────────────────────────────────────────────────────────────
function promptKey(key as String) as Boolean
    if m.upNext.visible then
        if LCase(key) = "ok" or key = "play" then playNextEpisode()
        if key = "back" then closeVideo()
        return true
    end if
    if m.promptKind = "" then return false
    kind = m.promptKind
    if LCase(key) = "ok" then
        dismissPrompt()
        if kind = "next" then playNextEpisode() else goToMoment(m.playing.marks.intro.to)
        return true
    end if
    ' Back and Down do what they always do. The rest is for the player, which has the remote again now.
    dismissPrompt()
    if key = "back" or key = "down" then return false
    steps = { left: -10, rewind: -10, replay: -10, right: 10, fastforward: 10 }
    if steps[key] <> invalid then goToMoment(shownFrom() + Int(m.video.position) + steps[key])
    if key = "play" then spokenPause()
    return true
end function
