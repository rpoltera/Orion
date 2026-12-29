sub init()
    m.face = m.top.findNode("face")
    m.glow = m.top.findNode("glow")
    m.glow.blendColor = orionBlue()
end sub

sub showPerson()
    person = m.top.person
    if person = invalid then return
    m.top.findNode("name").text = person.name
    m.top.findNode("role").text = person.role
    m.face.uri = person.image
    letters = ""
    for each word in person.name.Split(" ")
        if Len(letters) < 2 then letters = letters + UCase(Left(word, 1))
    end for
    m.top.findNode("initials").text = letters
end sub

sub showSelection()
    m.glow.visible = m.top.selected
end sub

sub showPageColor()
    m.top.findNode("mask").blendColor = m.top.pageColor
end sub
