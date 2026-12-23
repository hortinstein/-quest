-- Run from a QuestieDB checkout with Lua 5.1 (QuestieDB bundles one for Linux and Windows):
--   cd /path/to/QuestieDB
--   lua5.1 /path/to/-quest/scripts/build-quest-catalog.lua | gzip -n > /path/to/-quest/site/data/quest-catalog.json.gz
--
-- QuestieDB's own loader folds every static correction into the raw tables, including
-- the ones that add quest givers. Reading the raw files directly misses those.
local config = dofile("src/config.lua")
local flavor
for _, candidate in ipairs(config.flavors) do
    if candidate.name == "Forever" then flavor = candidate end
end
assert(flavor, "No Forever flavor in this checkout")
local loaded = dofile("generator/flavor.lua").load(flavor)
local function entities(name) return loaded[name].entities end
local quests, npcs, objects, items = entities("Quest"), entities("Npc"), entities("Object"), entities("Item")

local function read(path)
    local handle = assert(io.open(path))
    local text = handle:read("*a")
    handle:close()
    return text
end

-- Zone names. Dungeons keep their own name instead of rolling up into the zone around
-- them, and their alternative area IDs (Gnomeregan quests use 133) resolve to the dungeon.
local zones, parents, dungeonByArea, instances = {}, {}, {}, {}
for name, id in read("src/corrections/enum/zones.lua"):gmatch("([A-Z][A-Z_0-9]+)%s*=%s*(%d+)") do
    zones[tonumber(id)] = name:lower():gsub("_", " "):gsub("%f[%a]%a", string.upper)
end
for child, parent, name in read("support/Forever/Zones/subZoneToParentZone.lua"):gmatch("%[(%d+)%] = (%d+), %-%- [^\n]- %-> ([^\n]+)") do
    child, parent = tonumber(child), tonumber(parent)
    if child ~= parent then parents[child] = parent end
    zones[parent] = name:gsub("%s*%(.-%)%s*$", "")
end
-- The Forever map IDs have several records named Dalaran. All belong to the dungeon.
parents[16560] = 16544
for id, name, alternatives in read("support/Forever/Zones/dungeons.lua"):gmatch('\n%s+%[(%d+)%] = {"([^"]+)",([^%s]-),%d+,{{') do
    id = tonumber(id)
    zones[id], instances[id], dungeonByArea[id] = name, true, name
    for alternative in alternatives:gmatch("%d+") do dungeonByArea[tonumber(alternative)] = name end
end
local function zoneName(id)
    if not id or id <= 0 then return nil end
    local visited = {}
    while parents[id] and not instances[id] and not visited[id] do
        visited[id] = true
        id = parents[id]
    end
    return zones[id]
end

local escapes = { ['"'] = '\\"', ['\\'] = '\\\\' }
local function stringJson(value)
    return '"' .. value:gsub('[%z\1-\31\\"]', function(c)
        return escapes[c] or string.format("\\u%04x", c:byte())
    end) .. '"'
end
local function list(values) return "[" .. table.concat(values, ",") .. "]" end
local function ids(values)
    local output = {}
    for _, id in ipairs(values or {}) do
        if type(id) == "number" and id > 0 then output[#output + 1] = tostring(id) end
    end
    return #output > 0 and list(output) or nil
end

-- Quest givers. Coordinates are missing for givers inside dungeons.
local function pickups(quest)
    local output, seen = {}, {}
    local function add(record, kind, id, area, point)
        local name = zoneName(area)
        if not name then return end
        local x, y = tonumber(point and point[1]), tonumber(point and point[2])
        local mapped = x and y and x >= 0 and x <= 100 and y >= 0 and y <= 100
        if not mapped and not instances[area] then return end
        local text = '{"name":' .. stringJson(record[1]) .. ',"zone":' .. stringJson(name)
            .. (mapped and ',"x":' .. x .. ',"y":' .. y or "") .. ',"type":"' .. kind .. '","id":' .. id .. '}'
        if not seen[text] then
            seen[text] = true
            output[#output + 1] = text
        end
    end
    local started = quest[2] or {}
    for index, kind in ipairs({ "npc", "object" }) do
        for _, id in ipairs(started[index] or {}) do
            local record = (index == 1 and npcs or objects)[id]
            if record and record[1] then
                for area, points in pairs(record[index == 1 and 7 or 4] or {}) do
                    for _, point in ipairs(points) do add(record, kind, id, area, point) end
                end
            end
        end
    end
    table.sort(output)
    return list(output)
end

-- Items that start a quest, with up to three creatures that drop them.
local function itemStarts(quest)
    local output = {}
    for _, id in ipairs((quest[2] or {})[3] or {}) do
        local item = items[id]
        if item and item[1] then
            local drops = {}
            for _, npcId in ipairs(item[2] or {}) do
                local npc = npcs[npcId]
                if npc and npc[1] and #drops < 3 then
                    local areas = {}
                    for area in pairs(npc[7] or {}) do areas[#areas + 1] = zoneName(area) end
                    table.sort(areas)
                    drops[#drops + 1] = '{"name":' .. stringJson(npc[1])
                        .. (areas[1] and ',"zone":' .. stringJson(areas[1]) or "") .. '}'
                end
            end
            output[#output + 1] = '{"name":' .. stringJson(item[1]) .. ',"id":' .. id .. ',"drops":' .. list(drops) .. '}'
        end
    end
    return #output > 0 and list(output) or nil
end

local professions = {
    [129] = "First Aid", [164] = "Blacksmithing", [165] = "Leatherworking", [171] = "Alchemy", [182] = "Herbalism",
    [185] = "Cooking", [186] = "Mining", [197] = "Tailoring", [202] = "Engineering", [333] = "Enchanting",
    [356] = "Fishing", [393] = "Skinning",
}

-- Requirements that armory data cannot confirm.
local function restriction(q)
    local sort = q[17]
    if q[19] or q[20] then return "reputation" end
    if q[30] or q[31] or q[35] then return "profession" end
    if q[18] and not professions[q[18][1]] then return "skill" end
    if q[25] and q[25] > 0 then return "part of another quest" end
    -- Negative categories cover holidays, professions and classes. A class quest is
    -- described by its class mask, so only the others stay restricted.
    if sort and sort < 0 and not (q[7] and q[7] ~= 0) then return "special category" end
end

-- Unused placeholders, and the numbered Nightmare Incursion missions from Season of Discovery.
local function isUnavailable(name)
    return name:find("<%u+>") or name:find(" Mission [IVX]+: ")
end

local order = {}
for id, quest in pairs(quests) do
    if quest[1] and not isUnavailable(quest[1]) then order[#order + 1] = id end
end
table.sort(order)
local lines = {}
for _, id in ipairs(order) do
    local q = quests[id]
    local out = { '"id":' .. id, '"name":' .. stringJson(q[1]) }
    local function add(key, value)
        if value then out[#out + 1] = stringJson(key) .. ":" .. value end
    end
    local function positive(key, value) add(key, value and value > 0 and value) end
    local zone = dungeonByArea[q[17]] or zoneName(q[17])
    local objectives = table.concat(q[8] or {}, "\n")
    local limit = restriction(q)
    add("starts", pickups(q))
    add("items", itemStarts(q))
    add("zone", zone and stringJson(zone))
    add("objectives", objectives ~= "" and stringJson(objectives))
    add("minLevel", q[4] or 0)
    add("level", q[5] or 0)
    positive("maxLevel", q[32])
    add("raceMask", q[6] and q[6] ~= 0 and string.format("%.0f", q[6]))
    add("classMask", q[7] and q[7] ~= 0 and q[7])
    add("allOf", ids(q[12]))
    add("anyOf", ids(q[13]))
    positive("next", q[22])
    positive("parent", q[25])
    positive("breadcrumb", q[27])
    add("exclusive", ids(q[16]))
    positive("until", q[33]) -- Offered only until this quest is turned in.
    positive("after", q[34]) -- Offered once this quest is accepted or turned in.
    if q[18] and professions[q[18][1]] then
        add("skill", list({ stringJson(professions[q[18][1]]), q[18][2] or 1 }))
    end
    -- specialFlags bit 2 marks escort and exploration quests, which need no special access.
    add("repeatable", (q[24] or 0) % 2 == 1 and "true")
    add("sharable", math.floor((q[23] or 0) / 8) % 2 == 1 and "true")
    add("restricted", limit and stringJson(limit))
    lines[#lines + 1] = "{" .. table.concat(out, ",") .. "}"
end
io.write("[\n", table.concat(lines, ",\n"), "\n]\n")
