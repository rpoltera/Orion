' For a banner that follows the highlight: a single move shows at once, but while the remote runs on through titles or
' channels only the one it stops at does. Otherwise a slow Roku draws every one it passed, long after the remote stopped.

' True for a single move, false while one move follows the other.
function isSingleMove() as Boolean
    single = true
    if m.lastMove = invalid then
        m.lastMove = CreateObject("roTimespan")
    else
        single = m.lastMove.TotalMilliseconds() > 500
    end if
    m.lastMove.Mark()
    return single
end function
