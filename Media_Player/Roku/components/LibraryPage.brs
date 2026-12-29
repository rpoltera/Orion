sub init()
    m.banner = m.top.findNode("banner")
    m.banner.observeField("videoState", "onTrailerState")
    m.banner.observeField("pageColor", "paint")
    m.rowNames = [m.top.findNode("rowName0"), m.top.findNode("rowName1")]
    m.tiles = [makeTiles("tiles0"), makeTiles("tiles1")]
    m.first = 0
    paint()
end sub

function columnsShown() as Integer
    return 7
end function

function makeTiles(groupId as String) as Object
    group = m.top.findNode(groupId)
    tiles = []
    for column = 0 to columnsShown() - 1
        tile = group.createChild("ShelfTile")
        tile.translation = [column * 172, 0]
        tiles.Push(tile)
    end for
    return tiles
end function

sub showPlace()
    place = m.top.place
    if place = invalid or m.top.content = invalid then return
    row = m.top.content.getChild(place.row)
    ' The row stands still until the focus would leave the screen.
    if m.shown = invalid or not row.isSameNode(m.shown) then m.first = 0
    m.shown = row
    if place.item < m.first then m.first = place.item
    if place.item >= m.first + columnsShown() then m.first = place.item - columnsShown() + 1
    chosen = -1
    if place.focused then chosen = place.item - m.first
    showRow(0, row, m.first, chosen)
    showRow(1, m.top.content.getChild(place.row + 1), 0, -1)
    item = row.getChild(place.item)
    if m.banner.item <> invalid then
        if m.banner.item.isSameNode(item) then return
    end if
    m.banner.item = item
end sub

sub showRow(line as Integer, row as Dynamic, first as Integer, chosen as Integer)
    m.rowNames[line].text = ""
    if row <> invalid then m.rowNames[line].text = row.title
    for column = 0 to columnsShown() - 1
        tile = m.tiles[line][column]
        item = invalid
        if row <> invalid then item = row.getChild(first + column)
        tile.visible = item <> invalid
        if item <> invalid then
            same = false
            if tile.itemContent <> invalid then same = tile.itemContent.isSameNode(item)
            if not same then tile.itemContent = item
        end if
        tile.selected = column = chosen
    end for
end sub

sub showTrailer()
    m.banner.videoUrl = m.top.trailerUrl
end sub

sub onTrailerState()
    if m.banner.videoState <> "playing" then m.top.trailerEnd = m.banner.videoState
end sub

sub paint()
    for each line in m.tiles
        for each tile in line
            tile.pageColor = m.banner.pageColor
        end for
    end for
end sub
