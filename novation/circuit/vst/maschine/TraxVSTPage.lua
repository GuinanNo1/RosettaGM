------------------------------------------------------------------------------------------------------------------------
-- TraxVST page for Maschine+: the two screens laid out like a Circuit Tracks (black) or Circuit Rhythm (grey).
-- github.com/GuinanNo1/RosettaGM, novation/circuit/vst/maschine. MPL-2.0. The way a page of its own is made, registered
-- and fed with parameters follows Native Instruments' PanelPage.lua (Copyright (c) 2026 inMusic NI GmbH, Apache License 2.0).
--
-- The 8 buttons are the 8 tracks. The page arrows change the view: Macros and steps, Mixer, Project, Sounds.
-- The knobs are always the plug-in's own page of eight parameters (core/params.hpp has their order).
-- Names, steps and scenes come from a text file the plug-in keeps up to date while its parameter "Screen link" is
-- not 0 (core/screen.hpp). Without it the page still works, with plain names.
------------------------------------------------------------------------------------------------------------------------

require "Scripts/Shared/Pages/PageMaschine"
require "Scripts/Shared/Components/ScreenMaschine"
require "Scripts/Shared/Helpers/MaschineHelper"

local class = require 'Scripts/Shared/Helpers/classy'
TraxVSTPage = class( 'TraxVSTPage', PageMaschine )

TraxVSTPage.PageID = nil     -- set by the controller once the page is registered

local KEY = "traxvst"
local FIRST_LINE = KEY.." 1\n"  -- how the plug-in's text file starts
local POLL_TICKS = 2            -- the controller timer runs 50 times a second
local FOLDERS = { "/dev/shm", "/tmp" }

-- Pages of eight parameters, counted from the page that starts with "Pack"
local PAGE_PROJECT, PAGE_MIXER, PAGE_KNOBS, PAGE_SOUNDS, PAGE_MUTES, PAGE_MORE = 0, 1, 2, 10, 11, 12
local COLUMN_TRACK, COLUMN_LINK = 0, 3      -- on PAGE_MORE
local VIEWS = { "macros", "mixer", "project", "sounds" }

local ATTR_SKIN = NI.UTILS.Symbol("skin")
local ATTR_FRAME = NI.UTILS.Symbol("frame")
local ATTR_INK = NI.UTILS.Symbol("ink")

local LINK_COUNT = 1000

------------------------------------------------------------------------------------------------------------------------
-- The plug-in's parameters
------------------------------------------------------------------------------------------------------------------------

local function focusModule()

    local Slot = NI.DATA.StateHelper.getFocusSlot(App)
    local Module = Slot and Slot:getModule()
    local Info = Module and Module:getInfo()
    if not Info or Info:getId() ~= NI.DATA.ModuleInfo.ID_PLUGINHOST then
        return nil
    end

    local Name = NI.DATA.SlotAlgorithms.getDisplayName(Slot)
    if string.gsub(string.lower(Name or ""), "[^%l%d]", "") ~= KEY then
        return nil
    end

    return Module

end

local function parameterName(Param)
    return Param and NI.GUI.ParameterWidgetHelper.getParameterName(Param) or ""
end

local function normalized(Param)
    return math.max(0, math.min(1, MaschineHelper.getModulatedValueNormalized(Param) or 0))
end

local function whole(Value)
    return math.floor(Value + 0.5)
end

local function clip(Text, Length)
    return #Text > Length and string.sub(Text, 1, Length - 2)..".." or Text
end

------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage.hasFocus()
    return TraxVSTPage.PageID ~= nil and focusModule() ~= nil
end

function TraxVSTPage.open()

    if TraxVSTPage.hasFocus() then
        NHLController:getPageStack():pushPage(TraxVSTPage.PageID)
    end

end

------------------------------------------------------------------------------------------------------------------------
-- The page
------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage:__init(Controller)

    PageMaschine.__init(self, "TraxVSTPage", Controller)

    self.PageLEDs = { NI.HW.LED_CONTROL }

    self.CvShown = {}             -- what each widget shows now
    self.CvTicks = 0
    self.CvBase = 0               -- the plug-in page that starts with "Pack"
    self.CvBaseFound = false
    self.CvGoals = {}             -- parameters on their way to a value
    self.CvHead = nil             -- the plug-in's text file, taken apart
    self.CvLive = {}
    self.CvHeadText = nil
    self.CvLiveText = nil
    self.CvMissing = 0
    self.CvLastLink = 0

    self:setupScreen()

end

------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage:setupScreen()

    self.Screen = ScreenMaschine(self)
    self.Screen:addScreenButtonBar(self.Screen.ScreenLeft, {"", "", "", ""}, "HeadButton")
    self.Screen:addScreenButtonBar(self.Screen.ScreenRight, {"", "", "", ""}, "HeadButton")

    self.CvWidgets = {}
    local function add(Side, Name, Style)
        local Screen = Side == 1 and self.Screen.ScreenLeft or self.Screen.ScreenRight
        local Widget = NI.GUI.insertLabel(Screen, "Cv"..Name)
        Widget:style("", Style)
        Widget:setNoAlign(true)
        self.CvWidgets[Name] = Widget
        self.CvShown[Name] = {}
    end

    -- in drawing order
    for Side = 1, 2 do
        add(Side, "Back"..Side, "CvBack")
        add(Side, "Info"..Side, "CvInfo")
        for Column = 1, 4 do
            local Index = (Side - 1) * 4 + Column
            add(Side, "Tab"..Index, "CvTab")
            add(Side, "TabText"..Index, "CvTabText")
            add(Side, "Knob"..Index, "CvKnob")
            add(Side, "Name"..Index, "CvName")
            add(Side, "Value"..Index, "CvValue")
            for Row = 0, 1 do
                add(Side, "Pad"..(Index + Row * 8), "CvPad")
                add(Side, "PadText"..(Index + Row * 8), "CvPadText")
            end
        end
    end

end

------------------------------------------------------------------------------------------------------------------------

-- (Names of this page's own start with cv or Cv: the base classes have methods called show and the like.)
-- Each of these touches a widget only when what it shows changes
function TraxVSTPage:cvText(Name, Text)
    if self.CvShown[Name].Text ~= Text then
        self.CvShown[Name].Text = Text
        self.CvWidgets[Name]:setText(Text)
    end
end

function TraxVSTPage:cvShow(Name, Visible)
    if self.CvShown[Name].Visible ~= Visible then
        self.CvShown[Name].Visible = Visible
        self.CvWidgets[Name]:setVisible(Visible)
    end
end

function TraxVSTPage:cvLook(Name, Attribute, Key, Value)
    if self.CvShown[Name][Key] ~= Value then
        self.CvShown[Name][Key] = Value
        self.CvWidgets[Name]:setAttribute(Attribute, Value)
    end
end

function TraxVSTPage:cvPlace(Name, X, Y)
    local Shown = self.CvShown[Name]
    if Shown.X ~= X or Shown.Y ~= Y then
        Shown.X, Shown.Y = X, Y
        self.CvWidgets[Name]:setPos(X, Y)
    end
end

function TraxVSTPage:cvPlaceWidgets()

    for Side = 1, 2 do
        self:cvPlace("Back"..Side, 0, 0)
        self:cvPlace("Info"..Side, 13, 38)
    end
    for Index = 1, 8 do
        local X = 120 * ((Index - 1) % 4)
        self:cvPlace("Tab"..Index, X + 1, 1)
        self:cvPlace("TabText"..Index, X + 1, 7)
        for Row = 0, 1 do
            self:cvPlace("Pad"..(Index + Row * 8), X + 5, 207 + 33 * Row)
            self:cvPlace("PadText"..(Index + Row * 8), X + 5, 207 + 33 * Row)
        end
    end

end

-- The macro knobs stand in two heights, as on the Circuit; the others in one row
function TraxVSTPage:cvPlaceKnobs(Staggered)

    for Index = 1, 8 do
        local X = 120 * ((Index - 1) % 4)
        local Y = Staggered and (Index % 2 == 0 and 64 or 85) or 74
        self:cvPlace("Knob"..Index, X + 31, Y)
        self:cvPlace("Name"..Index, X, Y + 55)
        self:cvPlace("Value"..Index, X, Y + 72)
    end

end

------------------------------------------------------------------------------------------------------------------------

-- Runs Function unless an earlier call failed: an error must not repeat on every timer tick
function TraxVSTPage:cvGuarded(Function)

    if self.CvFailed then
        return
    end

    local Ok, Error = pcall(Function)
    if not Ok then
        self.CvFailed = true
        print("TraxVSTPage stopped: "..tostring(Error))
        pcall(function() self.CvWidgets.Info1:setText("The page stopped. SHIFT + button 1 goes back.") end)
    end

end

------------------------------------------------------------------------------------------------------------------------
-- Pages of parameters, and parameters that aren't on a knob
------------------------------------------------------------------------------------------------------------------------

-- Which page starts with "Pack": the first one, unless this Maschine lists other parameters before the plug-in's own.
-- TraxVST before 0.4.5 had 2080 MIDI controllers there, and Maschine didn't get past them.
function TraxVSTPage:cvFindBase(Module)

    for Page = 0, math.min(400, Module:getNumPages(0)) - 1 do
        if parameterName(Module:getParameter(0, Page, 0)) == "Pack" and parameterName(Module:getParameter(0, Page, 1)) == "Project" then
            self.CvBase = Page
            self.CvBaseFound = true
            return
        end
    end

end

-- nil until the plug-in's own parameters are found: never turn somebody else's
function TraxVSTPage:cvParameter(Page, Column)

    local Module = self.CvBaseFound and focusModule()
    return Module and Module:getParameter(0, self.CvBase + Page, Column) or nil

end

function TraxVSTPage:cvPage()
    return NI.DATA.ParameterCache.getFocusPage(App) - self.CvBase
end

function TraxVSTPage:cvGoToPage(Page)

    local Cache = NI.DATA.ParameterCache
    local Steps = self.CvBase + Page - Cache.getFocusPage(App)
    for _ = 1, math.abs(Steps) do
        Cache.advanceFocusPage(App, Steps > 0)
    end

end

-- Turns a parameter as a knob would. This is the only way to change a plug-in's parameter from here: the calls named
-- setFloatParameter... take Maschine's own float parameters, get nothing when handed a plug-in's, and then Maschine
-- itself crashes (segfault at 0, Maschine 3.7.3, 2 Jan 2027). No pcall catches that.
local function turn(Param, Delta)
    NI.DATA.ParameterAccess.addParameterWheelDelta(App, Param, Delta, true, false)
end

-- Sets a parameter (0..1) that isn't on a knob. The timer turns it there in steps, measuring how far one step goes.
function TraxVSTPage:cvSetParameter(Page, Column, Value)

    if self:cvParameter(Page, Column) then
        self.CvGoals[Page * 8 + Column] = { Page = Page, Column = Column, Value = Value, Tries = 0 }
    end

end

function TraxVSTPage:cvFollowGoals()

    for Key = PAGE_MUTES * 8, PAGE_MORE * 8 + 7 do
        local Goal = self.CvGoals[Key]
        -- after a turn, two ticks for the value to arrive
        if Goal and Goal.Wait and Goal.Wait > 0 then
            Goal.Wait = Goal.Wait - 1
        elseif Goal then
            local Param = self:cvParameter(Goal.Page, Goal.Column)
            local Now = Param and normalized(Param) or Goal.Value
            local Away = Goal.Value - Now
            if math.abs(Away) < 0.0004 or Goal.Tries >= 25 then
                self.CvGoals[Key] = nil
                if Param and Key == PAGE_MORE * 8 + COLUMN_LINK then
                    -- any number will do, so keep the one it stopped at
                    self.CvLink = whole(Now * LINK_COUNT)
                end
            else
                local Unit = Goal.Sent and (Now - Goal.From) / Goal.Sent or 0
                if Unit <= 0 then
                    -- first step, or it was too small to move a parameter with few values
                    Unit = Goal.Unit and Goal.Unit / 2 or 0.01
                end
                Goal.Unit = Unit
                Goal.From = Now
                Goal.Sent = math.max(-4000, math.min(4000, Away / Unit))
                if math.abs(Goal.Sent) < 1 then
                    Goal.Sent = Away > 0 and 1 or -1
                end
                Goal.Tries = Goal.Tries + 1
                Goal.Wait = 2
                turn(Param, Goal.Sent)
            end
        end
    end

end

------------------------------------------------------------------------------------------------------------------------
-- What the plug-in says about itself
------------------------------------------------------------------------------------------------------------------------

-- Gives the focused plug-in a number of its own, so that two TraxVSTs don't write into the same file
function TraxVSTPage:cvNewLink()

    if self.CvLastLink == 0 then
        local Ok, Seconds = pcall(os.time)
        self.CvLastLink = Ok and Seconds % LINK_COUNT or 0
    end
    self.CvLastLink = self.CvLastLink % (LINK_COUNT - 1) + 1
    self.CvLink = self.CvLastLink
    self.CvLinkAge = 0
    self:cvForget()
    self:cvSetParameter(PAGE_MORE, COLUMN_LINK, self.CvLink / LINK_COUNT)

end

function TraxVSTPage:cvForget()
    self.CvHead, self.CvHeadText, self.CvLiveText, self.CvLive, self.CvMissing = nil, nil, nil, {}, 0
end

local function takeApart(Text)

    local Out = {}
    for Key, Value in string.gmatch(Text, "([%w]+) ([^\n]*)\n") do
        Out[Key] = Value
    end
    return Out

end

function TraxVSTPage:cvReadFile()

    local Param = self:cvParameter(PAGE_MORE, COLUMN_LINK)
    local Number = Param and whole(normalized(Param) * LINK_COUNT) or 0

    -- another TraxVST has the focus now, or this one never got its number
    self.CvLinkAge = (self.CvLinkAge or 0) + 1
    if self.CvLink and Number ~= self.CvLink and not self.CvGoals[PAGE_MORE * 8 + COLUMN_LINK] and self.CvLinkAge > 10 then
        if self.CvLinkRetries < 5 then
            self.CvLinkRetries = self.CvLinkRetries + 1
            self:cvNewLink()
        end
        return
    end

    if Number == 0 then
        return
    end

    local File = nil
    for _, Folder in ipairs(self.CvFolder and { self.CvFolder } or FOLDERS) do
        File = io.open(Folder.."/traxvst-"..Number..".txt", "rb")
        if File then
            self.CvFolder = Folder
            break
        end
    end
    if not File then
        self.CvMissing = self.CvMissing + 1
        if self.CvMissing > 25 then
            self.CvFolder = nil
            self:cvForget()
        end
        return
    end
    local Text = File:read("*a") or ""
    File:close()

    local Cut = string.find(Text, "\nlive\n", 1, true)
    if not Cut or string.sub(Text, 1, #FIRST_LINE) ~= FIRST_LINE or string.sub(Text, -5) ~= "\nend\n" then
        return
    end
    self.CvMissing = 0
    self.CvLinkRetries = 0
    local Head, Live = string.sub(Text, #FIRST_LINE + 1, Cut), string.sub(Text, Cut + 6)
    if Head ~= self.CvHeadText then
        self.CvHeadText = Head
        self.CvHead = takeApart(Head)
    end
    if Live ~= self.CvLiveText then
        self.CvLiveText = Live
        self.CvLive = takeApart(Live)
    end

end

------------------------------------------------------------------------------------------------------------------------
-- Drawing
------------------------------------------------------------------------------------------------------------------------

local TRACKS = { "Synth 1", "Synth 2", "MIDI 1", "MIDI 2", "Drum 1", "Drum 2", "Drum 3", "Drum 4" }

function TraxVSTPage:cvView()

    local Page = self:cvPage()
    if Page >= PAGE_KNOBS and Page < PAGE_SOUNDS then
        return "macros", Page - PAGE_KNOBS + 1
    end
    local Param = self:cvParameter(PAGE_MORE, COLUMN_TRACK)
    local Track = Param and whole(normalized(Param) * 7) + 1 or 1
    return Page == PAGE_MIXER and "mixer" or Page == PAGE_PROJECT and "project" or Page == PAGE_SOUNDS and "sounds" or nil, Track

end

local function decibels(Value)
    local Level = -40 + 52 * Value
    return Level <= -39.9 and "Off" or string.format("%+.1f dB", Level)
end

-- One knob: its name, its value, where it points and its colour. Name nil: no knob here.
function TraxVSTPage:cvKnob(Index, Name, Value, At, Color)

    self:cvShow("Knob"..Index, Name ~= nil and At ~= nil)
    self:cvShow("Name"..Index, Name ~= nil)
    self:cvShow("Value"..Index, Name ~= nil)
    if Name == nil then
        return
    end
    self:cvLook("Name"..Index, ATTR_SKIN, "Skin", self.CvSkin)
    self:cvLook("Value"..Index, ATTR_SKIN, "Skin", self.CvSkin)
    self:cvText("Name"..Index, clip(Name, 17))
    self:cvText("Value"..Index, clip(Value, 15))
    if At then
        self:cvLook("Knob"..Index, ATTR_SKIN, "Skin", self.CvSkin..Color)
        self:cvLook("Knob"..Index, ATTR_FRAME, "Frame", "f"..whole(math.max(0, math.min(1, At)) * 63))
    end

end

function TraxVSTPage:cvDrawKnobs(View, Track, Params)

    local Head, Live = self.CvHead or {}, self.CvLive
    local Rhythm = Head.kind == "rhythm"
    self:cvPlaceKnobs(View == "macros")

    for Index = 1, 8 do
        local Param = Params[Index]
        local At = Param and normalized(Param) or 0

        if not Param then
            self:cvKnob(Index, nil)

        elseif View == "macros" then
            local Saved, Name = string.match(Head["knob"..Track..Index] or "", "^(%d+) (.*)$")
            if Saved then
                local Value = math.max(0, math.min(127, tonumber(Saved) + whole(At * 254 - 127)))
                self:cvKnob(Index, Name, tostring(Value), Value / 127, "t"..Track)
            elseif self.CvHead then
                self:cvKnob(Index, nil)
            else
                self:cvKnob(Index, "Knob "..Index, string.format("%+d", whole(At * 254 - 127)), At, "t"..Track)
            end

        elseif View == "mixer" then
            local Off = string.sub(Live.muted or "", Index, Index) == "1"
            if not Rhythm and (Index == 3 or Index == 4) then
                self:cvKnob(Index, "No sound", "", nil)
            else
                self:cvKnob(Index, "Level", Off and "Muted" or decibels(At), At, Off and "grey" or "t"..Index)
            end

        elseif View == "sounds" then
            if not Rhythm and (Index == 3 or Index == 4) then
                self:cvKnob(Index, "No sound", "", nil)
            else
                local Number = whole(At * 128)
                self:cvKnob(Index, Head["sound"..Index] or "Sound", Number == 0 and "As saved" or tostring(Number), At, "t"..Index)
            end

        else
            local Name, Value = parameterName(Param), nil
            if Index == 1 then
                Value = Head.pack or tostring(whole(At * 128))
            elseif Index == 2 then
                Value = Head.project or tostring(whole(At * 64))
            elseif Index == 3 then
                Value = ({ "Off", "Host tempo", "On its own", "Project tempo" })[whole(At * 3) + 1]
            elseif Index == 4 then
                local Scene = whole(At * 16)
                Value = Scene == 0 and "Project" or tostring(Scene)
            elseif Index == 5 or Index == 6 then
                Value = At > 0.5 and "On" or "Off"
            elseif Index == 7 then
                local Filter = whole(At * 127)
                Name = "Filter"
                Value = Filter == 64 and "Off" or Filter < 64 and "Low "..Filter or "High "..Filter
            else
                Value = decibels(At)
            end
            self:cvKnob(Index, Name, Value, At, "amber")
        end
    end

end

function TraxVSTPage:cvDrawTabs(View, Track)

    local Head, Live = self.CvHead or {}, self.CvLive
    local Shift = self.Controller:getShiftPressed()

    for Index = 1, 8 do
        local Off = string.sub(Live.muted or "", Index, Index) == "1"
        local Selected = View ~= "mixer" and Index == Track
        local State = Selected and 1 or Off and 2 or 0
        self:cvLook("Tab"..Index, ATTR_SKIN, "Skin", self.CvSkin)
        self:cvLook("Tab"..Index, ATTR_FRAME, "Frame", "f"..((Index - 1) * 3 + State))
        self:cvLook("TabText"..Index, ATTR_INK, "Ink", Selected and "dark" or Off and "dim" or "light")
        self:cvText("TabText"..Index, Shift and Index == 1 and "BACK" or Head["track"..Index] or TRACKS[Index])
    end

end

function TraxVSTPage:cvDrawPads(View, Track)

    local Head, Live = self.CvHead, self.CvLive
    local Steps = View == "macros"
    local First = Steps and 16 * (tonumber(Live.page) or 0) or 0
    local Now = tonumber(Steps and Live.step or Live.scene) or 0
    -- just after a track button the plug-in still describes the track before
    local Known = Head ~= nil and (not Steps or tonumber(Live.track) == Track)

    for Index = 1, 16 do
        local Mark = Known and string.sub((Steps and Live.steps or Head.scenes) or "", Index, Index) or "-"
        local State
        if Steps then
            State = Mark == "x" and 2 or Mark == "." and 1 or 0
            if Known and Index == Now then
                State = State == 2 and 4 or 3
            end
        else
            State = Known and Index == Now and 4 or Mark == "1" and 1 or 0
        end
        self:cvLook("Pad"..Index, ATTR_SKIN, "Skin", self.CvSkin)
        self:cvLook("Pad"..Index, ATTR_FRAME, "Frame", "f"..((Steps and Track - 1 or 8) * 5 + State))
        self:cvLook("PadText"..Index, ATTR_INK, "Ink", (State == 2 or State == 4) and "dark" or State == 0 and "dim" or "light")
        self:cvText("PadText"..Index, tostring(First + Index))
    end

end

function TraxVSTPage:cvDraw()

    if not self.CvBaseFound then
        return
    end

    local View, Track = self:cvView()
    if not View then
        return
    end

    local Head, Live = self.CvHead or {}, self.CvLive
    self.CvSkin = Head.kind == "rhythm" and "rhythm" or "tracks"
    self:cvLook("Back1", ATTR_SKIN, "Skin", self.CvSkin)
    self:cvLook("Back2", ATTR_SKIN, "Skin", self.CvSkin)

    local Title = View == "mixer" and "Mixer: the buttons mute" or View == "project" and (Head.project and Head.tempo and clip(Head.project, 40)..", "..Head.tempo.." BPM" or "Project") or View == "sounds" and "Sounds"
        or Head["sound"..Track] or "Macros"
    if View == "macros" and Head["sound"..Track] == "MIDI only" then
        Title = "MIDI tracks play other gear: no sound here"
    end
    local Right = Head.message or Head.pack or (self.CvMissing > 0 or not self.CvLink) and "Waiting for the plug-in" or ""
    if Head.pack and not Head.message then
        if (tonumber(Live.scene) or 0) > 0 then
            Right = clip(Right, 26).."    Scene "..Live.scene
        end
        if (tonumber(Live.bar) or 0) > 0 then
            Right = Right.."    Bar "..Live.bar
        end
    end
    self:cvText("Info1", clip(Title, 52))
    self:cvText("Info2", clip(Right, 56))

    self:cvDrawTabs(View, Track)
    self:cvDrawKnobs(View, Track, self.ParameterHandler.Parameters)
    self:cvDrawPads(View, Track)

end

------------------------------------------------------------------------------------------------------------------------
-- What Maschine calls
------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage:onShow(Show)

    if Show then

        self.CvFailed = false
        self:cvGuarded(function()
            self.CvGoals = {}
            self.CvLinkRetries = 0
            self.CvLink = nil
            self.CvBaseFound = false
            self.CvLooked = false
            self.CvStarted = false      -- the timer does the rest, once Maschine has finished opening the page
            self:cvPlaceWidgets()
            self.ParameterHandler.PrevNextPageFunc = function(Inc)
                self:cvGuarded(function() self:cvChangeView(Inc) end)
            end
        end)
        NHLController:setEncoderMode(NI.HW.ENC_MODE_CONTROL)
        -- as on the plug-in page: the pads play the selected sound
        if NI.HW.FEATURE.PADS then
            NHLController:setPadMode(NI.HW.PAD_MODE_SOUND)
        end

    else

        NHLController:setEncoderMode(NI.HW.ENC_MODE_NONE)
        -- nobody looks: the plug-in stops writing
        pcall(function()
            local Param = self:cvParameter(PAGE_MORE, COLUMN_LINK)
            if Param then
                turn(Param, -4000)
            end
        end)
        self.CvGoals = {}
        self.CvLink = nil

    end

    PageMaschine.onShow(self, Show)

end

function TraxVSTPage:cvChangeView(Inc)

    if not self.CvBaseFound then
        return
    end

    local View, Track = self:cvView()
    local At = 1
    for Index, Name in ipairs(VIEWS) do
        if Name == View then
            At = Index
        end
    end
    At = math.max(1, math.min(#VIEWS, At + (Inc > 0 and 1 or -1)))
    self:cvGoToPage(({ PAGE_KNOBS + Track - 1, PAGE_MIXER, PAGE_PROJECT, PAGE_SOUNDS })[At])

end

-- Not the base class: on a borrowed page id it would make button 1 the pin button
function TraxVSTPage:updateScreenButtons(ForceUpdate)

    self:cvGuarded(function()
        local View, Track = self:cvView()
        for Index = 1, 8 do
            local Button = self.Screen.ScreenButton[Index]
            Button:setVisible(true)
            Button:setEnabled(true)
            local Off = string.sub(self.CvLive.muted or "", Index, Index) == "1"
            if View == "mixer" then
                Button:setSelected(not Off)
            else
                Button:setSelected(Index == Track)
            end
        end
        self.Controller:updateScreenButtonLEDs(self.Screen.ScreenButton)
    end)

end

-- The eight parameters of the plug-in's page, as Maschine's own plug-in page collects them
function TraxVSTPage:cvCollectParameters()

    local Params = {}
    for Index = 1, 8 do
        Params[Index] = NI.DATA.ParameterCache.getParameterByPosition(App, Index - 1)
    end
    return Params

end

function TraxVSTPage:updateParameters(ForceUpdate)

    local Params = self:cvCollectParameters()
    local At = 1
    self:cvGuarded(function()
        local View = self:cvView()
        for Index, Name in ipairs(VIEWS) do
            if Name == View then
                At = Index
            end
        end
    end)
    self.ParameterHandler.NumPages = #VIEWS
    self.ParameterHandler.PageIndex = At
    self.ParameterHandler:setParameters(Params, true)
    self.Controller.CapacitiveList:assignParametersToCaps(Params)

    self:cvGuarded(function() self:cvDraw() end)

    PageMaschine.updateParameters(self, ForceUpdate)

end

function TraxVSTPage:onControllerTimer()

    self.CvTicks = self.CvTicks + 1
    if self.CvTicks % POLL_TICKS ~= 0 then
        return
    end

    self:cvGuarded(function()

        if not focusModule() or not MaschineHelper:isShowingPlugins() then
            if NHLController:getPageStack():getTopPage() == TraxVSTPage.PageID then
                NHLController:getPageStack():popPage()
            end
            return
        end

        if not self.CvBaseFound then
            if self.CvTicks % 50 == 0 or not self.CvLooked then
                self.CvLooked = true
                self:cvFindBase(focusModule())
            end
            if not self.CvBaseFound then
                self:cvText("Info1", "Maschine doesn't list TraxVST's knobs")
                self:cvText("Info2", "Install TraxVST 0.4.5 or later")
                return
            end
        end
        if not self.CvLink then
            self:cvNewLink()
        end
        -- start where the plug-in was left, or on the macros of its track
        local View, Track = self:cvView()
        if not View then
            self:cvGoToPage(PAGE_KNOBS + Track - 1)
        elseif View == "macros" and not self.CvStarted then
            self:cvSetParameter(PAGE_MORE, COLUMN_TRACK, (Track - 1) / 7)
        end
        self.CvStarted = true
        self:cvFollowGoals()
        self:cvReadFile()
        local Params = self:cvCollectParameters()
        for Index = 1, 8 do
            self.ParameterHandler.Parameters[Index] = Params[Index]
        end
        self:cvDraw()

    end)
    self:updateScreenButtons(false)

end

function TraxVSTPage:onScreenButton(Index, Pressed)

    if not Pressed then
        return
    end
    if Index == 1 and (self.CvFailed or self.Controller:getShiftPressed()) then
        NHLController:getPageStack():popPage()
        return
    end

    self:cvGuarded(function()
        local View = self:cvView()
        if View == "mixer" then
            local Param = self:cvParameter(PAGE_MUTES, Index - 1)
            if Param then
                self:cvSetParameter(PAGE_MUTES, Index - 1, normalized(Param) > 0.5 and 0 or 1)
            end
        else
            self:cvSetParameter(PAGE_MORE, COLUMN_TRACK, (Index - 1) / 7)
            if View == "macros" and self.CvBaseFound then
                self:cvGoToPage(PAGE_KNOBS + Index - 1)
            end
        end
        self:cvDraw()
    end)

end

------------------------------------------------------------------------------------------------------------------------
