' The Orion "please wait" screen. It covers the app while a page takes more
' than a moment, counts down to when it should be ready, and when Orion is busy
' or restarting it tries again by itself instead of sending the viewer away.

sub initPleaseWait()
    m.wait = invalid
    m.waitIntro = ""
    m.waitGroup = m.top.findNode("pleaseWait")
    m.waitArt = m.top.findNode("waitArt")
    m.waitTitle = m.top.findNode("waitTitle")
    m.waitText = m.top.findNode("waitText")
    m.waitBar = m.top.findNode("waitBar")
    m.waitDelay = m.top.findNode("waitDelay")
    m.waitTick = m.top.findNode("waitTick")
    m.waitDelay.observeField("fire", "showWait")
    m.waitTick.observeField("fire", "updateWait")
    learned = CreateObject("roRegistrySection", "Orion").Read("waitSeconds")
    if learned <> "" then m.waitSeconds = ParseJson(learned)
    if m.waitSeconds = invalid then m.waitSeconds = {}
end sub

' what: the words after "Opening". request: how to ask again, or invalid when it should not be repeated.
sub beginWait(mode as String, what as String, request as Dynamic)
    m.wait = { mode: mode, what: what, request: request, tries: 0, retryIn: 0, clock: CreateObject("roTimespan") }
    m.wait.clock.Mark()
    m.waitDelay.control = "stop"
    m.waitDelay.control = "start"
    ' Right after signing in or connecting there is nothing behind it worth looking at.
    if m.waitIntro <> "" then showWait()
end sub

sub endWait()
    m.wait = invalid
    m.waitDelay.control = "stop"
    m.waitTick.control = "stop"
    m.waitGroup.visible = false
    m.waitArt.uri = ""
end sub

sub showWait()
    if m.wait = invalid or m.startupActive = true then return
    m.waitArt.uri = "pkg:/images/startup-art.jpg"
    m.waitGroup.visible = true
    m.waitTick.control = "start"
    if m.top.dialog = invalid then m.top.setFocus(true)
    updateWait()
end sub

sub updateWait()
    if m.wait = invalid then return
    if m.wait.retryIn > 0 then
        m.wait.retryIn = m.wait.retryIn - 1
        if m.wait.retryIn = 0 then
            askAgain()
            return
        end if
        m.waitTitle.text = m.wait.trouble
        m.waitText.text = "Please wait. Trying again in " + countOf(m.wait.retryIn, "second")
        m.waitBar.width = 0
        return
    end if
    waited = m.wait.clock.TotalSeconds()
    expected = expectedWait(m.wait.mode)
    m.waitTitle.text = "Please wait"
    if m.waitIntro <> "" then m.waitTitle.text = m.waitIntro
    if waited < expected then
        m.waitText.text = "Opening " + m.wait.what + ". Ready in about " + countOf(expected - waited, "second")
        m.waitBar.width = Int(320 * waited / expected)
    else
        if waited > expected + 6 then m.waitTitle.text = "Orion is busy"
        m.waitText.text = "Please wait. " + m.wait.what + " is almost ready"
        m.waitBar.width = 310
    end if
end sub

' A busy or restarting server is asked again. Returns false when the failure needs the viewer.
function retryWait(loader as Object) as Boolean
    if m.wait = invalid or m.wait.request = invalid or m.resolvingDeepLink then return false
    if not loader.busy then return false
    stopLoader()
    m.wait.tries = m.wait.tries + 1
    m.wait.retryIn = 5 * m.wait.tries + 1
    if m.wait.retryIn > 16 then m.wait.retryIn = 16
    m.wait.trouble = "Orion is busy"
    if loader.unreachable then m.wait.trouble = "Orion is starting up or not reachable"
    showWait()
    return true
end function

sub askAgain()
    tries = m.wait.tries
    request = m.wait.request
    if request.mode = "gridPage" then
        requestGridPage(request.page, request.how, request.position)
    else
        startLoader(request.mode, request.section, request.page, request.showName, request.userName, request.credential)
    end if
    if m.wait = invalid then return
    m.wait.tries = tries
    showWait()
end sub

' Remember how long each kind of page takes on this TV, so the countdown is right next time.
sub learnWait()
    if m.wait = invalid or m.wait.tries > 0 then return
    seconds = m.wait.clock.TotalSeconds() + 1
    if Abs(seconds - expectedWait(m.wait.mode)) < 2 then return
    m.waitSeconds[m.wait.mode] = seconds
    registry = CreateObject("roRegistrySection", "Orion")
    registry.Write("waitSeconds", FormatJson(m.waitSeconds))
    registry.Flush()
end sub

function expectedWait(mode as String) as Integer
    if m.waitSeconds[mode] <> invalid then return m.waitSeconds[mode]
    return 6
end function

function countOf(count as Integer, word as String) as String
    if count = 1 then return "1 " + word
    return count.ToStr() + " " + word + "s"
end function

' While the screen is up only Back (stop waiting) and * (server settings) do anything.
function waitKey(key as String) as Boolean
    if not m.waitGroup.visible then return false
    if key = "back" then
        leaveWait()
    else if key = "options" then
        cancelLoader()
        openSettingsDialog()
    end if
    return true
end function

sub leaveWait()
    canGoBack = m.wait <> invalid and m.wait.request <> invalid and m.homeContent <> invalid
    cancelLoader()
    m.waitIntro = ""
    if m.moviePage.visible then
        m.top.setFocus(true)
    else if canGoBack then
        goBack()
    else
        m.backStack = []
        focusCurrentView()
    end if
end sub
