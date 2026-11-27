sub init()
    m.focusBorder = m.top.findNode("focusBorder")
    m.card = m.top.findNode("card")
    m.background = m.top.findNode("background")
    m.poster = m.top.findNode("poster")
    m.menuShade = m.top.findNode("menuShade")
    m.menuTitle = m.top.findNode("menuTitle")
    m.menuSubtitle = m.top.findNode("menuSubtitle")
    m.info = m.top.findNode("info")
    m.descriptionLines = [
        m.top.findNode("descriptionLine0")
        m.top.findNode("descriptionLine1")
        m.top.findNode("descriptionLine2")
        m.top.findNode("descriptionLine3")
        m.top.findNode("descriptionLine4")
        m.top.findNode("descriptionLine5")
    ]
    m.detailsTimer = m.top.findNode("detailsTimer")
    m.detailsTimer.observeField("fire", "closeDetails")
    m.detailsOpen = false
    m.wasFocused = false
    m.item = invalid
end sub

sub showContent()
    item = m.top.itemContent
    if item = invalid then return
    m.item = item
    poster = posterUri(item.hdPosterUrl)
    hasPoster = poster <> ""
    m.poster.visible = hasPoster
    m.poster.uri = poster
    m.background.color = "0x24272BFF"
    if item.accentColor <> invalid and item.accentColor <> "" then
        m.background.color = "0x" + cleanColor(item.accentColor, "24272B") + "FF"
    end if
    ' Network artwork is normally a transparent logo. Always place it on a
    ' solid black card instead of the generic blue section color.
    if item.orionKind = "network" then m.background.color = "0x000000FF"

    m.menuShade.visible = not hasPoster
    m.menuTitle.text = item.title
    m.menuTitle.visible = not hasPoster
    m.menuSubtitle.text = item.shortDescriptionLine1
    m.menuSubtitle.visible = not hasPoster

    setDescription(item.orionDescription)
    m.wasFocused = false
    updateFocusState()
end sub

sub setDescription(description as String)
    for each label in m.descriptionLines
        label.text = ""
    end for
    words = description.Trim().Split(" ")
    line = ""
    lineIndex = 0
    for each word in words
        if word <> "" then
            candidate = word
            if line <> "" then candidate = line + " " + word
            if Len(candidate) <= 23 then
                line = candidate
            else
                if lineIndex >= m.descriptionLines.Count() then exit for
                m.descriptionLines[lineIndex].text = line
                lineIndex = lineIndex + 1
                line = word
            end if
        end if
    end for
    if line <> "" and lineIndex < m.descriptionLines.Count() then
        m.descriptionLines[lineIndex].text = line
    end if
end sub

sub showFocus()
    updateFocusState()
end sub

sub updateFocusState()
    focused = m.top.focusPercent > 0.85
    if focused and not m.wasFocused then
        m.detailsOpen = true
        m.detailsTimer.control = "stop"
        m.detailsTimer.control = "start"
    else if not focused then
        m.detailsOpen = false
        m.detailsTimer.control = "stop"
    end if
    m.wasFocused = focused
    renderFocus()
end sub

sub closeDetails()
    m.detailsOpen = false
    renderFocus()
end sub

sub renderFocus()
    if m.item = invalid then return
    amount = m.top.focusPercent
    if amount < 0 then amount = 0
    if amount > 1 then amount = 1

    hasPoster = m.item.hdPosterUrl <> ""
    if hasPoster then
        detailsAmount = 0.0
        if amount > 0.85 and m.detailsOpen then detailsAmount = amount
        size = 1.0 + (0.2 * detailsAmount)
        m.card.scale = [size, size]
        m.card.translation = [-10 * detailsAmount, 90 * (1.0 - detailsAmount)]
        m.info.translation = [-10, 240 - (60 * detailsAmount)]
        m.info.visible = detailsAmount > 0.85
        ' The white focus backing must follow the same geometry as the card.
        ' Focus remains after the five-second details panel closes.
        m.focusBorder.translation = [-10 * detailsAmount - 2, 90 * (1.0 - detailsAmount) - 2]
        m.focusBorder.width = 104 * size + 4
        m.focusBorder.height = 150 * size + 60 * detailsAmount + 4
        m.focusBorder.visible = amount > 0.85
    else
        m.card.scale = [1.0, 1.0]
        m.card.translation = [0, 90]
        m.info.visible = false
        m.focusBorder.visible = false
    end if
end sub

function cleanColor(value as Dynamic, fallback as String) as String
    color = ""
    if value <> invalid then color = value.ToStr()
    if Left(color, 1) = "#" then color = Mid(color, 2)
    if Len(color) <> 6 then color = fallback
    return UCase(color)
end function

function posterUri(value as Dynamic) as String
    if type(value) = "String" or type(value) = "roString" then return value
    return ""
end function
