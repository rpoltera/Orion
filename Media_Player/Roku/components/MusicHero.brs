' The banner of the music and music video pages: the song in focus. On another card it keeps the song it had, or takes
' the first one.

function isMusicPage() as Boolean
    return m.currentSection = "music" or m.currentSection = "musicVideos" or Left(m.currentSection, 12) = "genre:music:"
end function

function bannerSong(item as Object) as Object
    if isRecording(item) then m.musicHeroItem = item
    if m.musicHeroItem = invalid then m.musicHeroItem = firstSong()
    if m.musicHeroItem = invalid then return item
    return m.musicHeroItem
end function

' The first song with a cover, or else the first one.
function firstSong() as Dynamic
    first = invalid
    if m.shelfContent = invalid then return first
    for r = 0 to m.shelfContent.getChildCount() - 1
        row = m.shelfContent.getChild(r)
        for n = 0 to row.getChildCount() - 1
            candidate = row.getChild(n)
            if isRecording(candidate) then
                if candidate.hdPosterUrl <> "" then return candidate
                if first = invalid then first = candidate
            end if
        end for
    end for
    return first
end function
