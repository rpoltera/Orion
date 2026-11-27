sub setMusicHeroVisible(enabled as Boolean)
    m.musicHero.visible = enabled
    if not enabled then m.musicHeroArt.uri = ""
    m.heroTitle.visible = not enabled
    m.heroMeta.visible = not enabled
    m.heroEyebrow.visible = not enabled
    m.heroPlayButton.visible = not enabled
    m.heroDetailsButton.visible = not enabled
end sub

function showMusicHero(item as Object) as Boolean
    isMusicPage = m.currentSection = "music" or Left(m.currentSection, 12) = "genre:music:"
    if not isMusicPage then
        setMusicHeroVisible(false)
        return false
    end if
    if item.orionKind = "music" then m.musicHeroItem = item
    if m.musicHeroItem = invalid and m.shelfContent <> invalid then
        for r = 0 to m.shelfContent.getChildCount() - 1
            row = m.shelfContent.getChild(r)
            for n = 0 to row.getChildCount() - 1
                candidate = row.getChild(n)
                if candidate.orionKind = "music" then
                    if m.musicHeroItem = invalid then m.musicHeroItem = candidate
                    if candidate.hdPosterUrl <> "" then
                        m.musicHeroItem = candidate
                        exit for
                    end if
                end if
            end for
            if m.musicHeroItem <> invalid then exit for
        end for
    end if
    setMusicHeroVisible(true)
    m.heroPoster.visible = false
    m.heroTile.visible = false
    m.sceneBackdrop.visible = false
    track = m.musicHeroItem
    if track = invalid then
        m.musicHeroTitle.text = "Your music, all in one place"
        m.musicHeroMeta.text = "Browse genres and your music library below"
        m.musicHeroArt.uri = ""
    else
        m.musicHeroTitle.text = track.title
        m.musicHeroMeta.text = track.shortDescriptionLine1
        if track.musicAlbum <> "" then m.musicHeroMeta.text = m.musicHeroMeta.text + Chr(10) + track.musicAlbum
        m.musicHeroArt.uri = track.hdPosterUrl
    end if
    return true
end function
