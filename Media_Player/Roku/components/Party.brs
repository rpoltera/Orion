' Watching together: this TV shows the same moment of a title as everybody else in the party.
' Orion only keeps where the film is. One request waits for news from it; twice a second the TV
' compares its own place with the party's. Whoever started the party tells the others where it is.

' Seconds apart that nobody notices, and how far ahead the TV may be to simply wait for the others.
function partyApart() as Float
    return 1.5
end function

function partyWaitable() as Float
    return 20.0
end function

sub initParty()
    m.party = invalid
    m.partyWanted = false
    m.partyNews = invalid
    m.partyTold = invalid
    m.partyAside = invalid
    m.partyDialog = invalid
    m.partyFaces = m.top.findNode("partyFaces")
    m.partyTick = m.top.findNode("partyTick")
    m.partyTick.observeField("fire", "keepInStep")
end sub

function inParty() as Boolean
    return m.party <> invalid
end function

function isPartyHost() as Boolean
    return inParty() and m.party.now.isHost = true
end function

' ── Getting in and out ──────────────────────────────────────────────────────
' path: what comes after /api/party/; without a body it only asks.
function askParty(path as String, body as Dynamic, heard as String) as Object
    task = newTask("party", "")
    task.report = { path: path, body: body }
    if heard <> "" then task.observeField("payload", heard)
    task.control = "RUN"
    return task
end function

sub openPartyDialog()
    if m.partyDialog <> invalid then return
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.keyboardDomain = "numeric"
    dialog.title = "Number of the party"
    dialog.text = ""
    dialog.buttons = ["Join", "Cancel"]
    dialog.observeField("buttonSelected", "onPartyDialog")
    dialog.observeField("wasClosed", "onPartyDialogClosed")
    m.partyDialog = dialog
    m.top.dialog = dialog
end sub

sub onPartyDialogClosed()
    m.partyDialog = invalid
end sub

sub onPartyDialog(event as Object)
    if m.partyDialog = invalid or not m.partyDialog.isSameNode(event.getRoSGNode()) then return
    code = CreateObject("roRegex", "[^0-9]", "").ReplaceAll(m.partyDialog.text, "")
    m.partyDialog.unobserveField("buttonSelected")
    m.partyDialog.unobserveField("wasClosed")
    m.partyDialog = invalid
    m.top.dialog = invalid
    if not m.video.visible then focusCurrentView()
    if event.getData() <> 0 then return
    if Len(code) <> 6 then
        showPlaybackMessage("Watch together", "The number of a party has six digits.")
        return
    end if
    leaveParty()
    m.partyAside = askParty(code + "/join", {}, "onPartyEntered")
end sub

' The title starts again without trailers in front, because everybody has to be at the same place in it.
sub startParty()
    m.partyWanted = true
    replayFromHere()
end sub

sub openPartyAtStart()
    if not m.partyWanted or m.playing = invalid then return
    m.partyWanted = false
    m.partyAside = askParty("create", { mediaId: m.playing.mediaId, position: partyPlace(), playing: true }, "onPartyEntered")
end sub

sub onPartyEntered(event as Object)
    if m.partyAside = invalid or not m.partyAside.isSameNode(event.getRoSGNode()) then return
    answer = ParseJson(event.getData())
    m.partyAside = invalid
    if answer = invalid then return
    if answer.failed <> invalid then
        showPlaybackMessage("Watch together", answer.failed)
        return
    end if
    m.party = { member: answer.member, now: answer, clock: CreateObject("roTimespan"), settling: CreateObject("roTimespan"), settleFor: 0, was: "playing", waiting: false, jumped: false, lag: 3.0, idle: 0, faces: true, turn: 0, settledMove: -1, trailer: "" }
    takeParty(answer)
    m.partyAside = askParty(answer.code + "/me", { member: answer.member, camera: false, faces: true, stills: true }, "")
    m.partyTick.control = "start"
    if isPartyHost() then showNotice("Party number " + partyNumber() + ". Others join with it.")
    if not isPartyHost() then showParty()
end sub

' Quietly: the one who leaves knows it.
sub leaveParty()
    m.partyWanted = false
    if not inParty() then return
    m.partyAside = askParty(m.party.now.code + "/leave", { member: m.party.member }, "")
    forgetParty()
end sub

sub forgetParty()
    m.partyTick.control = "stop"
    dropTask(m.partyNews)
    dropTask(m.partyTold)
    m.partyNews = invalid
    m.partyTold = invalid
    m.party = invalid
    drawFaces()
end sub

sub partyIsOver(words as String)
    forgetParty()
    if m.video.visible then closeVideo()
    showPlaybackMessage("Watch together", words)
end sub

function partyNumber() as String
    code = m.party.now.code
    return Left(code, 3) + " " + Mid(code, 4)
end function

' ── What Orion says ─────────────────────────────────────────────────────────
sub listenToParty()
    if m.partyNews <> invalid then return
    now = m.party.now
    m.partyNews = askParty(now.code + "/state?member=" + m.party.member + "&after=" + now.version.ToStr(), invalid, "onPartyNews")
end sub

sub onPartyNews(event as Object)
    if m.partyNews = invalid or not m.partyNews.isSameNode(event.getRoSGNode()) then return
    m.partyNews = invalid
    hearParty(ParseJson(event.getData()))
end sub

sub onPartyTold(event as Object)
    if m.partyTold = invalid or not m.partyTold.isSameNode(event.getRoSGNode()) then return
    m.partyTold = invalid
    hearParty(ParseJson(event.getData()))
end sub

sub hearParty(answer as Dynamic)
    if not inParty() or answer = invalid then return
    if answer.failed <> invalid then
        ' A busy Orion is asked again with the next tick.
        if answer.busy <> true then partyIsOver(answer.failed)
        return
    end if
    if stringValue(answer, "ended") <> "" then
        partyIsOver(answer.ended)
        return
    end if
    before = m.party.now.mediaId
    takeParty(answer)
    if isPartyHost() then return
    if m.party.now.mediaId <> before or partyTrailer() <> m.party.trailer then showParty()
end sub

sub takeParty(answer as Object)
    if answer.version < m.party.now.version then return
    m.party.now = answer
    m.party.clock.Mark()
    drawFaces()
end sub

sub tellParty(news as Object)
    if m.partyTold <> invalid then return
    news.member = m.party.member
    m.partyTold = askParty(m.party.now.code + "/state", news, "onPartyTold")
end sub

' ── Keeping step ────────────────────────────────────────────────────────────
' Where the party is now, in seconds of the title.
function partyMoment() as Float
    moment = m.party.now.position
    if m.party.now.playing = true then moment = moment + m.party.clock.TotalMilliseconds() / 1000
    return moment
end function

function partyPlace() as Float
    return m.playing.startedAt + m.video.position
end function

' ── The trailers of whoever started the party ─────────────────────────────
function partyTrailer() as String
    if m.party.now.clip = invalid then return ""
    return stringValue(m.party.now.clip, "id")
end function

function seesPartyTrailer() as Boolean
    return inParty() and m.party.trailer <> ""
end function

' A trailer of theirs, or else the title.
sub showParty()
    trailer = partyTrailer()
    m.party.trailer = trailer
    if trailer = "" then
        playPartyTitle()
        return
    end if
    clip = m.party.now.clip
    if m.video.visible then
        reportPosition()
        stopShowing()
    end if
    startPlayback({ mediaId: trailer, title: stringValue(clip, "title") }, appendToken(normalizeServer(m.top.serverUrl) + clip.url), "mp4")
    if clip.position > 2 then m.video.seek = clip.position
end sub

sub playPartyTitle()
    now = m.party.now
    title = stringValue(now.item, "title")
    from = partyMoment()
    if now.playing = true then from = from + m.party.lag
    if m.video.visible then
        reportPosition()
        stopShowing()
    end if
    m.party.was = "playing"
    m.party.waiting = false
    m.party.jumped = now.playing = true
    startVideoAt({ mediaId: now.mediaId, title: title }, Int(from), noChoices())
    settleParty(10)
end sub

' After doing something to the video, its state needs a moment to be true.
sub settleParty(seconds as Integer)
    m.party.settleFor = seconds
    m.party.settling.Mark()
end sub

function partySettled() as Boolean
    return m.party.settling.TotalSeconds() >= m.party.settleFor
end function

sub keepInStep()
    if not inParty() then return
    listenToParty()
    showFaces()
    m.party.turn = m.party.turn + 1
    if m.party.turn mod 2 = 0 then refreshFaces()
    if seesPartyTrailer() and m.video.visible then
        m.party.idle = 0
        return
    end if
    if not m.video.visible or m.playing = invalid then
        waitForPartyVideo()
        return
    end if
    m.party.idle = 0
    state = m.video.state
    if state <> "playing" and state <> "paused" then
        if isPartyHost() and m.party.now.playing = true and m.playing.started then tellParty({ position: partyPlace(), playing: false })
        return
    end if
    if isPartyHost() then
        leadParty(state)
    else if m.playing.mediaId = m.party.now.mediaId then
        followParty(state)
    end if
end sub

' The video did not come up, or the viewer went elsewhere: about ten seconds later the party goes on without this TV.
sub waitForPartyVideo()
    if m.loader <> invalid and m.loader.mode = "play" then return
    m.party.idle = m.party.idle + 1
    if m.party.idle > 20 then leaveParty()
end sub

sub leadParty(state as String)
    now = m.party.now
    news = { position: partyPlace(), playing: state = "playing" }
    if m.playing.mediaId <> now.mediaId then
        news.mediaId = m.playing.mediaId
        tellParty(news)
    else if news.playing <> now.playing or Abs(news.position - partyMoment()) > partyApart() then
        tellParty(news)
    end if
end sub

sub followParty(state as String)
    if not partySettled() then return
    party = m.party
    wanted = "paused"
    if party.now.playing = true then wanted = "playing"
    ahead = partyPlace() - partyMoment()

    if party.waiting then
        ' The others have caught up, or paused meanwhile.
        if wanted = "playing" and ahead > 0.2 and ahead < partyWaitable() then return
        party.waiting = false
        bringVideoTo(wanted, state)
    else if state <> party.was then
        ' Somebody here used the remote.
        party.was = state
        if party.now.mayControl = true then
            tellParty({ position: partyPlace(), playing: state = "playing" })
        else
            bringVideoTo(wanted, state)
        end if
    else if wanted <> state then
        bringVideoTo(wanted, state)
    else if wanted = "paused" then
        ' Once for each pause: a picture that stands still may be a little off.
        if Abs(ahead) > partyApart() and party.settledMove <> party.now.moves then
            party.settledMove = party.now.moves
            jumpToParty(0)
        end if
    else
        if party.jumped then
            ' How long a jump takes on this TV: the next one aims better.
            party.jumped = false
            party.lag = party.lag - ahead
            if party.lag < 0 then party.lag = 0
            if party.lag > 20 then party.lag = 20
        end if
        if ahead > partyApart() and ahead < partyWaitable() then
            party.waiting = true
            m.video.control = "pause"
        else if Abs(ahead) > partyApart() then
            jumpToParty(party.lag + 1)
        end if
    end if
end sub

sub bringVideoTo(wanted as String, state as String)
    m.party.was = wanted
    if wanted = "paused" and state = "playing" then m.video.control = "pause"
    if wanted = "playing" and state = "paused" then m.video.control = "resume"
    settleParty(1)
end sub

sub jumpToParty(extra as Float)
    goToMoment(Int(partyMoment() + extra))
    m.party.jumped = extra > 0
    ' What Orion had to send again starts by playing.
    if not m.playing.started then m.party.was = "playing"
    settleParty(3)
end sub

' ── Faces ───────────────────────────────────────────────────────────────────
' The others in the party, down the right edge; those with a camera with a picture about every second.
sub drawFaces()
    others = []
    if inParty() and m.party.faces then
        for each person in m.party.now.people
            if person.you <> true and others.Count() < 4 then others.Push(person)
        end for
    end if
    while m.partyFaces.getChildCount() > others.Count()
        m.partyFaces.removeChildrenIndex(1, m.partyFaces.getChildCount() - 1)
    end while
    for index = 0 to others.Count() - 1
        face = m.partyFaces.getChild(index)
        if face = invalid then face = m.partyFaces.createChild("PartyFace")
        face.translation = [0, index * 130]
        face.tag = others[index].tag
        face.name = stringValue(others[index], "name")
        face.camera = others[index].camera = true
    end for
    showFaces()
end sub

' The settings open where the faces are.
sub showFaces()
    m.partyFaces.visible = m.video.visible and not m.settingsPage.visible and m.partyFaces.getChildCount() > 0
end sub

sub refreshFaces()
    if not m.partyFaces.visible then return
    for index = 0 to m.partyFaces.getChildCount() - 1
        face = m.partyFaces.getChild(index)
        if face.camera then face.picture = appendToken(normalizeServer(m.top.serverUrl) + "/api/party/" + m.party.now.code + "/still/" + face.tag + "?member=" + m.party.member + "&n=" + m.party.turn.ToStr())
    end for
end sub

' ── The panel ───────────────────────────────────────────────────────────────
function partyRow() as Object
    if inParty() then return menuRow("Watch together", partyNumber(), "party", true)
    return { name: "Watch together", value: "Start a party", more: true, action: "startParty" }
end function

function partyMenu() as Object
    if not inParty() then return { title: "Watch together", rows: [] }
    now = m.party.now
    names = ""
    for each person in now.people
        if names <> "" then names = names + ", "
        names = names + stringValue(person, "name")
    end for
    rows = [
        { name: "Number", value: partyNumber() }
        { name: "Here", value: names }
        { name: "Show faces", value: onOrOff(m.party.faces), action: "partyFaces" }
    ]
    if isPartyHost() then rows.Push({ name: "All may pause", value: onOrOff(now.everyone = true), action: "partyEveryone" })
    leave = "Leave the party"
    if isPartyHost() then leave = "End the party"
    rows.Push({ name: leave, value: "", action: "partyLeave" })
    return { title: "Watch together", rows: rows }
end function

function onOrOff(chosen as Boolean) as String
    if chosen then return "On"
    return "Off"
end function

function pressPartyRow(action as String) as Boolean
    if action = "startParty" then
        closeSettingsPage()
        startParty()
    else if action = "joinParty" then
        closeSettingsPage()
        openPartyDialog()
    else if action = "partyFaces" then
        m.party.faces = not m.party.faces
        drawFaces()
        showPanel()
    else if action = "partyEveryone" then
        tellParty({ everyone: m.party.now.everyone <> true })
        m.party.now.everyone = m.party.now.everyone <> true
        showPanel()
    else if action = "partyLeave" then
        ' The title goes on here without the others.
        leaveParty()
        closeSettingsPage()
    else
        return false
    end if
    return true
end function
