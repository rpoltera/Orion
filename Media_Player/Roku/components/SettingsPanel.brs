' The panel at the right edge. Each menu is a list of rows; a row either opens
' another menu or does something. Menus are rebuilt from the current state every
' time they show, so nothing on them can be out of date.

sub initSettingsPanel()
    m.settingsPage = m.top.findNode("settingsPage")
    m.panelMenus = []
end sub

sub openPanel(menu as String)
    stopPreview()
    hideFocusPopup()
    m.settingsPage.message = ""
    m.panelMenus = [{ id: menu, index: 0 }]
    m.settingsPage.visible = true
    m.top.setFocus(true)
    showPanel()
end sub

' Settings of the title on its page or on screen.
sub openTitleSettings()
    openPanel("title")
end sub

function panelOpenAt(menu as String) as Boolean
    if not m.settingsPage.visible or m.panelMenus.Count() = 0 then return false
    return m.panelMenus[0].id = menu
end function

sub showPanel()
    menu = m.panelMenus.Peek()
    page = panelMenu(menu.id)
    menu.rows = page.rows
    if menu.index >= menu.rows.Count() then menu.index = 0
    m.settingsPage.title = page.title
    m.settingsPage.rows = menu.rows
    m.settingsPage.index = menu.index
end sub

function panelMenu(id as String) as Object
    if id = "app" then return appMenu()
    if id = "show" then return showMenu()
    if id = "directPlay" then return directPlayMenu()
    if id = "party" then return partyMenu()
    choices = titleChoices()
    if id = "quality" then
        rows = []
        for each quality in choices.qualities
            rows.Push(choiceRow(stringValue(quality, "label"), "ask", quality.id, quality.id = choices.ask))
        end for
        return { title: "Quality", rows: rows }
    else if id = "subtitles" then
        rows = [choiceRow("Off", "askSubtitle", "-1", choices.subtitle < 0)]
        for each track in choices.subtitles
            rows.Push(choiceRow(stringValue(track, "label"), "askSubtitle", track.index.ToStr(), track.index = choices.subtitle))
        end for
        return { title: "Subtitles", rows: rows }
    else if id = "audio" then
        rows = []
        for each track in choices.audioTracks
            rows.Push(choiceRow(stringValue(track, "label"), "askAudio", track.index.ToStr(), track.index = choices.audioTrack))
        end for
        return { title: "Audio", rows: rows }
    else if id = "playback" then
        return { title: "Playback Options", rows: [levelingRow()] }
    end if
    rows = [
        menuRow("Quality", qualityName(choices), "quality", choices.qualities.Count() > 0)
        menuRow("Direct Play", directPlayName(), "directPlay", true)
        menuRow("Subtitles", trackName(choices.subtitles, choices.subtitle, "Off"), "subtitles", choices.subtitles.Count() > 0)
        menuRow("Audio", trackName(choices.audioTracks, choices.audioTrack, "Automatic"), "audio", choices.audioTracks.Count() > 1)
        menuRow("Video", choices.picture, "", false)
        menuRow("Playback Options", "", "playback", true)
    ]
    if m.video.visible and m.playing <> invalid then rows.Push(partyRow())
    return { title: "Settings", rows: rows }
end function

function titleChoices() as Object
    if m.video.visible and m.playing <> invalid then return m.playing
    if m.movie <> invalid then return m.movie
    return noChoices()
end function

function menuRow(name as String, value as String, opens as String, available as Boolean) as Object
    if not available then opens = ""
    return { name: name, value: value, more: available, menu: opens }
end function

function choiceRow(name as String, field as String, value as String, current as Boolean) as Object
    return { name: name, value: "", on: current, field: field, choice: value }
end function

function levelingRow() as Object
    level = "Off"
    if m.volumeLeveling then level = "On"
    return { name: "Volume leveling", value: level, action: "leveling" }
end function

function panelKey(key as String) as Boolean
    if not m.settingsPage.visible then return false
    menu = m.panelMenus.Peek()
    if key = "back" or key = "left" then
        m.panelMenus.Pop()
        if m.panelMenus.Count() = 0 then closeSettingsPage() else showPanel()
    else if key = "options" then
        closeSettingsPage()
    else if key = "up" and menu.index > 0 then
        menu.index = menu.index - 1
        m.settingsPage.index = menu.index
    else if key = "down" and menu.index < menu.rows.Count() - 1 then
        menu.index = menu.index + 1
        m.settingsPage.index = menu.index
    else if LCase(key) = "ok" or key = "right" then
        row = menu.rows[menu.index]
        if row <> invalid then pressPanelRow(row, key)
    end if
    return true
end function

sub pressPanelRow(row as Object, key as String)
    if stringValue(row, "menu") <> "" then
        opened = { id: row.menu, index: 0 }
        rows = panelMenu(row.menu).rows
        for index = 0 to rows.Count() - 1
            if rows[index].on = true then opened.index = index
        end for
        m.panelMenus.Push(opened)
        showPanel()
    else if key = "right" then
        return
    else if stringValue(row, "field") = "directPlay" then
        chooseDirectPlay(row.choice, row.on)
    else if stringValue(row, "field") <> "" then
        chooseForTitle(row.field, row.choice, row.on)
    else if stringValue(row, "action") = "leveling" then
        switchVolumeLeveling()
    else if stringValue(row, "action") = "watchlist" then
        m.page.listed = not m.page.listed
        sendWatchlist("show:" + m.page.showName, m.page.listed)
        showPanel()
    else if stringValue(row, "action") = "shuffle" then
        closeSettingsPage()
        requestShuffle(m.page.showName)
    else if stringValue(row, "action") = "app" then
        closeSettingsPage()
        openSettingsDialog()
    else if pressPartyRow(stringValue(row, "action")) then
        return
    else if stringValue(row, "action") <> "" then
        pressAppRow(row.action)
    end if
end sub

' On the page Orion works out the rest again; on screen the video carries on from the same moment.
sub chooseForTitle(field as String, value as String, already as Boolean)
    choices = titleChoices()
    choices[field] = value
    m.panelMenus.Pop()
    if m.video.visible then
        closeSettingsPage()
        if not already then replayFromHere()
        return
    end if
    if field = "askSubtitle" then choices.subtitle = Val(value, 10)
    if field = "askAudio" then choices.audioTrack = Val(value, 10)
    showPanel()
    requestMovieDetails()
end sub

sub switchVolumeLeveling()
    m.volumeLeveling = not m.volumeLeveling
    registry = CreateObject("roRegistrySection", "Orion")
    value = "off"
    if m.volumeLeveling then value = "on"
    registry.Write("volumeLeveling", value)
    registry.Flush()
    if m.video.visible and m.playing <> invalid then
        closeSettingsPage()
        replayFromHere()
    else
        showPanel()
    end if
end sub

' Down, while a movie or an episode plays.
function playerKey(key as String) as Boolean
    if key <> "down" or not m.video.visible or m.playing = invalid or m.settingsPage.visible then return false
    openTitleSettings()
    return true
end function
