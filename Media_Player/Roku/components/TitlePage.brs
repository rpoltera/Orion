sub init()
    m.pageRectangle = m.top.findNode("page")
    m.artFade = m.top.findNode("artFade")
    m.buttonRow = m.top.findNode("buttonRow")
    m.buttonName = m.top.findNode("buttonName")
    m.badgeRow = m.top.findNode("badgeRow")
    m.shown = []
    m.firstPerson = 0
    m.faces = []
    cast = m.top.findNode("cast")
    for slot = 0 to peopleShown()
        face = cast.createChild("PersonTile")
        face.translation = [slot * 142, 0]
        face.visible = false
        m.faces.Push(face)
    end for
    paint()
end sub

' Eight whole ones; a ninth looks in at the edge.
function peopleShown() as Integer
    return 8
end function

sub showInfo()
    m.top.findNode("info").info = m.top.info
end sub

sub showArt()
    m.top.findNode("art").uri = m.top.art
end sub

sub paint()
    color = m.top.artColor
    if color = "" then color = "17233F"
    pageColor = "0x" + color + "FF"
    m.pageRectangle.color = pageColor
    m.artFade.blendColor = pageColor
    for each face in m.faces
        face.pageColor = pageColor
    end for
end sub

sub showBadges()
    m.badgeRow.removeChildrenIndex(m.badgeRow.getChildCount(), 0)
    for each text in m.top.badges
        badge = m.badgeRow.createChild("Group")
        back = badge.createChild("Poster")
        label = badge.createChild("Label")
        label.font = "font:SmallestBoldSystemFont"
        label.translation = [9, 0]
        label.height = 26
        label.vertAlign = "center"
        label.text = text
        back.uri = "pkg:/images/round.9.png"
        back.blendColor = "0x000000A6"
        back.width = Int(label.boundingRect().width) + 18
        back.height = 26
    end for
end sub

sub showButtons()
    m.buttonRow.removeChildrenIndex(m.buttonRow.getChildCount(), 0)
    m.shown = []
    x = 0
    for each button in m.top.buttons
        group = m.buttonRow.createChild("Group")
        group.translation = [x, 0]
        back = group.createChild("Poster")
        back.uri = "pkg:/images/round.9.png"
        back.width = 44
        back.height = 44
        glow = group.createChild("Poster")
        glow.uri = "pkg:/images/tile-glow.9.png"
        glow.blendColor = orionBlue()
        glow.translation = [-14, -14]
        glow.height = 72
        glow.visible = false
        icon = group.createChild("Poster")
        icon.uri = button.icon
        icon.width = 20
        icon.height = 20
        icon.translation = [12, 12]
        label = invalid
        if m.shown.Count() = 0 then
            label = group.createChild("Label")
            label.font = "font:SmallestBoldSystemFont"
            label.translation = [44, 0]
            label.height = 44
            label.vertAlign = "center"
            label.text = button.label
            icon.translation = [18, 12]
            back.width = Int(label.boundingRect().width) + 66
        end if
        glow.width = back.width + 28
        m.shown.Push({ back: back, glow: glow, icon: icon, label: label, x: x, width: back.width, name: button.label, on: button.on = true })
        x = x + back.width + 16
    end for
    showPlace()
end sub

sub showPeople()
    m.firstPerson = 0
    m.top.findNode("castName").visible = m.top.people.Count() > 0
    showFaces(-1)
end sub

sub showPlace()
    place = m.top.place
    if place = invalid then return
    m.buttonName.text = ""
    for index = 0 to m.shown.Count() - 1
        button = m.shown[index]
        chosen = index = place.button
        color = "0xFFFFFFFF"
        if button.on and not chosen then color = orionPale()
        button.icon.blendColor = color
        if button.label <> invalid then button.label.color = color
        button.back.blendColor = "0x0000004D"
        ' Watch keeps its color wherever the remote is.
        if index = 0 then button.back.blendColor = "0x2F6BFF80"
        button.glow.visible = chosen
        if chosen then
            button.back.blendColor = orionFill()
            if button.label = invalid then
                m.buttonName.text = button.name
                m.buttonName.translation = [72 + button.x + 22 - Int(m.buttonName.boundingRect().width / 2), 464]
            end if
        end if
    end for
    showFaces(place.person)
end sub

sub showFaces(chosen as Integer)
    people = m.top.people
    if people = invalid then return
    if chosen >= m.firstPerson + peopleShown() then m.firstPerson = chosen - peopleShown() + 1
    if chosen >= 0 and chosen < m.firstPerson then m.firstPerson = chosen
    for slot = 0 to m.faces.Count() - 1
        face = m.faces[slot]
        person = people[m.firstPerson + slot]
        face.visible = person <> invalid
        if person <> invalid then face.person = person
        face.selected = m.firstPerson + slot = chosen
    end for
end sub
