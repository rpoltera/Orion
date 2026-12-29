' Searching Orion by voice or by typing.
'
' While someone is browsing, a listening box owns the remote's microphone button, so what they say
' searches Orion instead of opening Roku's own search. Roku gives the microphone to one voice box at
' a time, and only while that box is "active". During a video, music, the settings page or a sign-in
' dialog the box lets go, and the button goes back to Roku or to that dialog.
sub initVoiceSearch()
    m.searchPage = m.top.findNode("searchPage")
    m.searchKeyboard = m.top.findNode("searchKeyboard")
    m.searchTyped = m.top.findNode("searchTyped")
    m.searchGo = m.top.findNode("searchGo")
    m.searchQuery = ""
    m.spokenText = ""
    ' The typing keyboard has a voice box of its own; the listening box must be the only one.
    m.searchKeyboard.textEditBox.voiceEnabled = false
    m.searchKeyboard.textEditBox.active = false
    m.searchKeyboard.observeField("text", "onSearchTyped")
    m.searchGo.observeField("buttonSelected", "submitTypedSearch")

    ' It has to count as visible to be given the microphone, so it is see-through rather than hidden.
    m.voiceBox = m.top.findNode("voiceBox")
    m.voiceBox.opacity = 0.0001
    m.voiceBox.hintText = "Say a movie or show to search Orion"
    m.voiceBox.voiceEnabled = true
    m.voiceBox.active = false
    m.voiceBox.observeField("text", "onSpokenText")
    m.voiceBox.observeField("isDictating", "onDictationChanged")
    for each node in [m.video, m.musicScreen, m.settingsPage]
        node.observeField("visible", "updateListening")
    end for
    m.top.observeField("dialog", "updateListening")
    m.top.observeField("focusedChild", "updateListening")
end sub

function canListen() as Boolean
    if m.startupActive = true or m.token = invalid or m.token = "" then return false
    if m.video.visible or m.musicScreen.visible or m.settingsPage.visible then return false
    return m.top.dialog = invalid
end function

sub updateListening()
    listening = canListen()
    if m.voiceBox.active = listening then return
    m.voiceBox.active = listening
    print "[Orion Voice] listening="; listening
end sub

' Roku writes the words into the box several times while someone is still talking.
' Hold them until the talking ends, then search once.
sub onSpokenText()
    text = m.voiceBox.text
    if text = "" then return
    m.spokenText = text
    if m.voiceBox.isDictating <> true then submitSpokenSearch()
end sub

sub onDictationChanged()
    if m.voiceBox.isDictating <> true then submitSpokenSearch()
end sub

sub submitSpokenSearch()
    if m.spokenText = "" then return
    query = spokenQuery(m.spokenText)
    m.spokenText = ""
    m.voiceBox.text = ""
    print "[Orion Voice] heard "; Len(query); " characters"
    if canListen() then searchFor(query)
end sub

' "Search Orion for Home Alone." means Home Alone.
function spokenQuery(text as String) as String
    query = CreateObject("roRegex", "^\s*search\s+(orion\s+)?for\s+", "i").Replace(text, "")
    return CreateObject("roRegex", "[\s.,!?]+$", "").Replace(query, "").Trim()
end function

' From any screen: remember the way back, then show the results.
sub searchFor(query as String)
    if query = "" then return
    hideSearchPage()
    hideFocusPopup()
    ' Another search replaces the results on screen instead of stacking up behind Back.
    if currentLocation().view <> "search" then pushCurrentLocation()
    closeGrid()
    if m.liveGuide.visible then setGuideVisible(false)
    loadSearch(query)
end sub

sub openSearchPage()
    stopPreview()
    hideFocusPopup()
    m.searchKeyboard.text = ""
    onSearchTyped()
    m.searchPage.visible = true
    m.searchKeyboard.setFocus(true)
end sub

' A hidden keyboard or button must not keep the remote.
sub hideSearchPage()
    if not m.searchPage.visible then return
    m.searchPage.visible = false
    m.top.setFocus(true)
end sub

sub onSearchTyped()
    m.searchTyped.text = m.searchKeyboard.text
end sub

sub submitTypedSearch()
    if m.searchPage.visible then searchFor(m.searchKeyboard.text.Trim())
end sub

' Keys the keyboard and the Search button did not use themselves.
function searchPageKey(key as String) as Boolean
    if not m.searchPage.visible then return false
    if key = "back" then
        hideSearchPage()
        focusCurrentView()
    else if key = "play" then
        submitTypedSearch()
    else if key = "down" or key = "right" then
        m.searchGo.setFocus(true)
    else if key = "up" or key = "left" then
        m.searchKeyboard.setFocus(true)
    end if
    return true
end function
