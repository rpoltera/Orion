' The shows of the live guide, as OrionLoadTask makes them: { startAt, endAt, title, name, episode, ... }.

' The one that is on at a moment, or invalid.
function showAt(shows as Dynamic, time as Integer) as Dynamic
    if shows = invalid then return invalid
    for each show in shows
        if show.startAt <= time and show.endAt > time then return show
    end for
    return invalid
end function

' The show by itself: the episode has its own place.
function nameOfShow(show as Object) as String
    if show.name <> invalid then return show.name
    return show.title
end function
