sub init()
    m.focusBorder = m.top.findNode("focusBorder")
    m.background = m.top.findNode("background")
    m.poster = m.top.findNode("poster")
    m.menuTitle = m.top.findNode("menuTitle")
    m.menuSubtitle = m.top.findNode("menuSubtitle")
    m.captionShade = m.top.findNode("captionShade")
    m.caption = m.top.findNode("caption")
    m.progressTrack = m.top.findNode("progressTrack")
    m.progressFill = m.top.findNode("progressFill")
    m.item = invalid
    m.hasPoster = false
end sub

sub showContent()
    item = m.top.itemContent
    if item = invalid then return
    m.item = item
    wide = false
    if item.hasField("orionWide") then wide = item.orionWide
    cardWidth = 128
    cardHeight = 192
    if wide then
        cardWidth = 236
        cardHeight = 133
    end if
    ' Wide cards use the 16:9 backdrop when there is one.
    uri = posterUri(item.hdPosterUrl)
    if wide and posterUri(item.orionBackdrop) <> "" then
        uri = item.orionBackdrop
        ' A small card does not need the full-screen picture.
        if Instr(1, uri, "/api/localimage?") > 0 then uri = uri + "&w=480"
    end if
    m.hasPoster = uri <> ""

    for each node in [m.background, m.poster]
        node.width = cardWidth
        node.height = cardHeight
    end for
    m.poster.loadWidth = cardWidth * 2
    m.poster.loadHeight = cardHeight * 2
    m.poster.visible = m.hasPoster
    m.poster.uri = uri
    if m.focusBorder <> invalid then
        m.focusBorder.width = cardWidth + 8
        m.focusBorder.height = cardHeight + 8
    end if

    m.background.color = "0x121621FF"
    if item.accentColor <> invalid and item.accentColor <> "" then
        m.background.color = "0x" + cleanColor(item.accentColor, "121621") + "FF"
    end if
    ' Network artwork is normally a transparent logo. Always place it on a
    ' solid black card instead of the generic blue section color.
    if item.orionKind = "network" then m.background.color = "0x000000FF"

    m.menuTitle.text = item.title
    m.menuTitle.width = cardWidth - 16
    m.menuTitle.translation = [8, Int(cardHeight / 2) - 46]
    m.menuTitle.visible = not m.hasPoster
    m.menuSubtitle.text = item.shortDescriptionLine1
    m.menuSubtitle.width = cardWidth - 16
    m.menuSubtitle.translation = [8, Int(cardHeight / 2) + 16]
    m.menuSubtitle.visible = not m.hasPoster

    ' Seasons and episodes share the show's poster, so their cards say which one they are.
    label = item.cardLabel
    if wide then label = item.title
    showCaption = m.hasPoster and label <> ""
    m.captionShade.width = cardWidth
    m.captionShade.translation = [0, cardHeight - 56]
    m.captionShade.visible = showCaption
    m.caption.width = cardWidth - 20
    m.caption.translation = [10, cardHeight - 33]
    m.caption.visible = showCaption
    m.caption.text = label

    progress = 0
    if item.orionProgress <> invalid then progress = item.orionProgress
    if progress > 100 then progress = 100
    m.progressTrack.visible = wide and progress > 0
    m.progressFill.visible = m.progressTrack.visible
    if progress > 0 then m.progressFill.width = Int(216 * progress / 100) + 1
    renderFocus()
end sub

sub renderFocus()
    if m.focusBorder = invalid or m.item = invalid then return
    ' Cards without artwork use the scene's outline instead.
    m.focusBorder.visible = m.hasPoster and m.top.focusPercent > 0.85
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