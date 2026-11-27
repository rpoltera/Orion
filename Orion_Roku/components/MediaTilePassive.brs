sub init()
    m.background = m.top.findNode("background")
    m.poster = m.top.findNode("poster")
    m.menuShade = m.top.findNode("menuShade")
    m.menuTitle = m.top.findNode("menuTitle")
    m.menuSubtitle = m.top.findNode("menuSubtitle")
end sub

sub showContent()
    item = m.top.itemContent
    if item = invalid then return
    poster = posterUri(item.hdPosterUrl)
    hasPoster = poster <> ""
    m.poster.visible = hasPoster
    m.poster.uri = poster
    m.background.color = "0x24272BFF"
    if item.accentColor <> invalid and item.accentColor <> "" then
        m.background.color = "0x" + cleanColor(item.accentColor, "24272B") + "FF"
    end if
    ' Keep transparent network logos on a clean black card.
    if item.orionKind = "network" then m.background.color = "0x000000FF"
    m.menuShade.visible = not hasPoster
    m.menuTitle.text = item.title
    m.menuTitle.visible = not hasPoster
    m.menuSubtitle.text = item.shortDescriptionLine1
    m.menuSubtitle.visible = not hasPoster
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
