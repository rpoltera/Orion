' The watchlist is kept by Orion for each viewer, the same in every Orion app.
' A show is on it as a whole, whichever of its episodes it was added from.

function watchlistButton(listed as Boolean, isShow as Boolean) as Object
    if listed then return { label: "On your watchlist", icon: "pkg:/images/icon-list.png", on: true }
    if isShow then return { label: "Add show to watchlist", icon: "pkg:/images/icon-list.png" }
    return { label: "Add to watchlist", icon: "pkg:/images/icon-list.png" }
end function

' key: a title's media id, or "show:" and a show's name.
sub sendWatchlist(key as String, wanted as Boolean)
    m.watchlistTask = newTask("watchlist", "")
    m.watchlistTask.report = { key: key, wanted: wanted }
    m.watchlistTask.control = "RUN"
end sub

' * on the page of a show.
function showMenu() as Object
    value = "No"
    if m.page.listed then value = "Yes"
    return { title: m.page.showName, rows: [
        { name: "Shuffle", value: "", action: "shuffle" }
        { name: "On your watchlist", value: value, action: "watchlist" }
        { name: "Orion settings", value: "", action: "app" }
    ] }
end function
