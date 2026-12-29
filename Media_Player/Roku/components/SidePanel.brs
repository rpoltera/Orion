' Nine rows fit; longer lists move under the mark.
function rowsShown() as Integer
    return 9
end function

sub init()
    m.mark = m.top.findNode("mark")
    m.mark.blendColor = orionFill()
    m.first = 0
    m.lines = []
    holder = m.top.findNode("lines")
    for slot = 0 to rowsShown() - 1
        line = holder.createChild("Group")
        line.translation = [0, slot * 50]
        name = addText(line, 20, 380, "left", "font:SmallBoldSystemFont")
        value = addText(line, 140, 236, "right", "font:SmallestSystemFont")
        sign = line.createChild("Poster")
        sign.translation = [384, 16]
        sign.width = 16
        sign.height = 16
        m.lines.Push({ group: line, name: name, value: value, sign: sign })
    end for
end sub

function addText(parent as Object, x as Integer, width as Integer, side as String, face as String) as Object
    label = parent.createChild("Label")
    label.translation = [x, 0]
    label.width = width
    label.height = 48
    label.vertAlign = "center"
    label.horizAlign = side
    label.font = face
    label.maxLines = 1
    return label
end function

sub showTitle()
    m.top.findNode("title").text = m.top.title
end sub

sub showMessage()
    m.top.findNode("message").text = m.top.message
end sub

sub showRows()
    rows = m.top.rows
    if rows = invalid then return
    index = m.top.index
    if index < m.first then m.first = index
    if index >= m.first + rowsShown() then m.first = index - rowsShown() + 1
    if m.first > rows.Count() - 1 then m.first = 0
    for slot = 0 to rowsShown() - 1
        line = m.lines[slot]
        row = rows[m.first + slot]
        line.group.visible = row <> invalid
        if row <> invalid then
            color = "0xD5DEEFFF"
            if m.first + slot = index then color = "0xFFFFFFFF"
            line.name.text = row.name
            line.name.color = color
            ' A name alone may use the whole line.
            line.name.width = 350
            if row.value <> "" then line.name.width = 170
            line.value.text = row.value
            line.value.color = color
            line.sign.visible = row.more = true or row.on = true
            line.sign.uri = "pkg:/images/icon-next.png"
            if row.on = true then line.sign.uri = "pkg:/images/icon-check.png"
            line.sign.blendColor = color
        end if
    end for
    m.mark.visible = rows.Count() > 0
    m.mark.translation = [820, 116 + (index - m.first) * 50]
end sub
