// 2026 NOTE with Angular 21 update and especially update of Grid/List/Map to a radiogroup for accessibility improvement:
// instead of two booleans, cardView and textView, now have one viewStateSignal that is one of AsGrid, AsList, AsMap.

import { Component, OnInit, ElementRef, inject, viewChild, ChangeDetectorRef, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntil } from "rxjs/operators";

import { ActivatedRoute, Router, Params } from '@angular/router';
import { HistoryMakerService } from '../historymakers/historymaker.service';
import { TitleManagerService } from '../shared/title-manager.service';
import { Story } from './story';
import { StorySetType} from './storyset-type';
import { TextSearchService } from '../text-search/text-search.service';
import { IDSearchService } from '../id-search/id-search.service';
import { TagService } from '../tag/tag.service';
import { SearchFormService } from '../shared/search-form/search-form.service';
import { PlaylistManagerService } from '../playlist-manager/playlist-manager.service'
import { SearchableFacetSpecifier } from './searchable-facet-specifier';
import { SearchResult } from './search-result';
import { StorySearchSortField } from './story-search-sort-field';
import { StoryFacets } from './story-facets';

import { Facets } from '../historymakers/facets';
import { FacetDetail, FacetFamilyContainer } from '../historymakers/facet-detail';
import { StoryFilterFamilyType, StoryFilterFamilyTypeCount, StoryFacetWithFamily } from './storyfilterfamily-type';

import { GlobalState, ViewState, Nullable } from '../app.global-state';
import { environment } from '../../environments/environment';
import { Playlist } from '../playlist-manager/playlist';

import { UserSettingsManagerService } from '../user-settings/user-settings-manager.service';

import { SearchFormOptions } from '../shared/search-form/search-form-options';
import { BaseComponent } from '../shared/base.component';

import { BiographyStorySetService } from '../biography-storyset/biography-storyset.service';
import { USMapDistribution } from '../US-map/US-map-distribution';
import { USMapManagerService } from '../US-map/US-map-manager.service';
import {LiveAnnouncer} from '@angular/cdk/a11y';
import { NgClass, NgPlural, NgPluralCase } from '@angular/common';
import { FocusMeDirective } from '../shared/focus-me.directive';
import { MyPanelComponent } from '../shared/my-panel/my-panel.component';
import { FormsModule } from '@angular/forms';
import { StoryStampComponent } from '../story-stamp/story-stamp.component';
import { USMapComponent } from '../US-map/US-map.component';
import { SearchFormComponent } from '../shared/search-form/search-form.component'; // used to read changes to set title, e.g., instead of
// <h2 aria-live="assertive" aria-atomic="true" class="sr-only">{{whateverSetTitle}}</h2> ...which sometimes was double-read by screen readers.
// Angular folks recognized this and added in a timer to take care of it in their LiveAnnouncer implementation.

@Component({
    selector: 'my-storyset',
    templateUrl: './storyset.component.html',
    styleUrls: ['./storyset.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FocusMeDirective, MyPanelComponent, FormsModule, NgClass, StoryStampComponent, USMapComponent, NgPlural, NgPluralCase, SearchFormComponent]
})
export class StorySetComponent extends BaseComponent implements OnInit {

    // Assign enum ViewState to a property to make it accessible in the html template (e.g., to use AsGrid, AsText, AsMap instead of 1, 2, 3 in the html)
    protected readonly MyViewState = ViewState;

    private route = inject(ActivatedRoute);
    private router = inject(Router);
    globalState = inject(GlobalState);
    private historyMakerService = inject(HistoryMakerService);
    private textSearchService = inject(TextSearchService);
    private idSearchService = inject(IDSearchService);
    private tagService = inject(TagService);
    private titleManagerService = inject(TitleManagerService);
    private userSettingsManagerService = inject(UserSettingsManagerService);
    private searchFormService = inject(SearchFormService);
    private biographyStorySetService = inject(BiographyStorySetService);
    private liveAnnouncer = inject(LiveAnnouncer);
    private myUSMapManagerService = inject(USMapManagerService);
    private playlistManagerService = inject(PlaylistManagerService);

    private changeDetectorRef = inject(ChangeDetectorRef);

    readonly radioGroup1_Map = viewChild<ElementRef>('rg1Map');
    readonly radioGroup1_Text = viewChild<ElementRef>('rg1Text');
    readonly radioGroup1_Pic = viewChild<ElementRef>('rg1Pic');
    readonly radioGroup2_Map = viewChild<ElementRef>('rg2Map');
    readonly radioGroup2_Text = viewChild<ElementRef>('rg2Text');
    readonly radioGroup2_Pic = viewChild<ElementRef>('rg2Pic');

    readonly MAX_REGION_US_STATES_TO_SHOW_IN_FILTER_AREA:number = 10; // need data from all 50+DC for map view, but don't show all 51, just the top N

    titleForStorySet: string; // includes a count
    screenReaderSummaryTitle: string; // abbreviated form (no count, paging, etc., given in this summary)

    allowIDSetCopy: boolean = false; // turn on additional UI if we have a story ID set to potentially copy

    viewStateSignal = signal<ViewState>(ViewState.AsGrid); // defaults to grid view; never is undefined (all view states mean something)

    signalFocusToStoryID: number = -1;

    signalFocusToRegionListItemID: string = ""; // used to signal which region in the list of regions inside a map component should get focus 

    signalFocusToRemoveFilterButtonIndicator: number = -1;
    signalFocusToPageOne: boolean = false;
    signalFocusToFinalPage: boolean = false;
    signalFocusToCloseFilterButton: boolean = false;
    signalFocusToOpenFilterButton: boolean = false;
    signalFocusToTitle: boolean = false; // is used in html rendering of this component

    // !!!TBD!!! REVISIT how to signal where focus should go after contents are all refreshed.
    private pending_storyFilterFamily: StoryFilterFamilyType = StoryFilterFamilyType.None;
    private pending_storyFilterValue: string = "";
    private pending_removeFilterButtonIndicator: number = -1;
    private pending_focusToFirstShownFilterFamily: boolean = false;
    private pending_focusOnPageOneButton: boolean = false;
    private pending_focusOnFinalPageButton: boolean = false;
    private pending_focusOnCloseFilterButton: boolean = false;
    private pending_focusOnOpenFilterButton: boolean = false;
    private pending_focusIntoMapRegionList: boolean = false;

    myCurrentQuery: Nullable<string> = null;
    myCurrentSearchTitleOnlyFlag: boolean = false;
    myCurrentSearchTranscriptOnlyFlag: boolean = false;
    myCurrentSearchParentBiographyID: number = this.globalState.NOTHING_CHOSEN;
    myCurrentSearchParentAccession: string = "";
    myCurrentSearchParentPreferredName: string = ""; // gets filled in perhaps by a service if we get a myCurrentSearchParentAccession
    myCurrentTitleForTextSearchPending: boolean = false; // used when negotiating use of 2 services filling out pieces of title (see myCurrentSearchParentPreferredName)
    myCurrentInterviewYearRangeFilter: Nullable<string> = null;
    myCurrentPage: number = 1;
    myCurrentFilterSpec: string = "";

    public myCurrentPageSize: number;
    public myModelledPageSize: number;

    totalStoriesFoundSuffix: Nullable<string> = null;
    myStoryList: Nullable<Story[]> = null;
    totalStoriesFound: number = 0; // a count that may be more than the "kept" page of stories in myStoryList
    fullResultSetTitleSuffix: string = ""; // cached information about the full result set used in constructing title

    USStateDistribution: Nullable<USMapDistribution> = null;

    myType: StorySetType = StorySetType.None; // gets assigned in ngOnInit via router params
    transcriptQueryContext: Nullable<string> = null; // gets assigned in ngOnInit via router params

    pages: number[] = [];
    lastPageInSet: number = 0;
    needPrevPage: boolean = false;
    needNextPage: boolean = false;
    needToggleDetails: boolean = false;
    showingFilterMenu: boolean = false; // changes the display of the page: filters on side with other items, or just filters in a menu

    showingMyClipsSet: boolean = false; // needed to gate extra UI for "my clips" marked set of stories

    myClips: Nullable<Playlist[]> = null;

    // NOTE: REVISIT THIS BECAUSE WE HAVE ASSUMPTIONS HERE ON EXACTLY 8 FACET GROUPS IN PARTICULAR FORMS.  MVC works for facets, but are not coded for extensibility at this point!!!
    // NOTE: facet groups are not the same for biographies and stories: with biographies there is a lastInitial facet for example.
    facetFamilies: FacetFamilyContainer[] = []; // initialized once, in constructor, so there is entry for each of the StoryFilterFamilyType values
    activeFacets: StoryFacetWithFamily[] = [];

    // TODO: Later consider whether to have each story set type (my clips, etc.) in its own component,
    // inheriting perhaps the base story set features of paging, titling, etc.  For now, all story sets except a single biography's story set
    // are here in this StorySet component.
    givenIDList: string = "";

    // Something just for given ID lists, an optional given title:
    givenIDListTitle: string = "";

    // Sorting
    isSortableSet: boolean = false; // used to control visibility of sort options
    storySearchSortFields: Nullable<StorySearchSortField[]> = null;
    myCurrentStorySearchSorting: number = 0; // indicator on the sorting in use

    minYearAllowed: number;

    showStoryUSStateFacetFilter: boolean = false;
    showStoryOrganizationFacetFilter: boolean = false;
    showStoryDecadeFacetFilter: boolean = false;
    showStoryYearFacetFilter: boolean = false;
    showStoryJobTypeFacetFilter: boolean = false;
    showStoryDecadeOfBirthFacetFilter: boolean = false;

    constructor() {

        super(); // since this is a derived class from BaseComponent
        const userSettingsManagerService = this.userSettingsManagerService;
        const myUSMapManagerService = this.myUSMapManagerService;
        const playlistManagerService = this.playlistManagerService;

        // Set up data structure for facet families.
        this.initializeFacetFamilies();

        // Start off with an empty signal about what to focus on (done after facet families initialized)
        this.clearSignalsForCurrentFocusSetting();

        this.myCurrentPageSize = this.globalState.StoryPageSize;
        this.myModelledPageSize = this.myCurrentPageSize;
        this.totalStoriesFound = 0;

        this.titleForStorySet = "ScienceMaker Story Set";
        this.screenReaderSummaryTitle = "ScienceMaker Story Set";

        myUSMapManagerService.clickedRegionID$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.filterOnUSMapRegion(value, false);
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });

        myUSMapManagerService.regionIDToClear$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.filterOnUSMapRegion(value, true);
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });

        // NOTE: these pipes assume this.facetFamilies already initialized (via this.initializeFacetFamilies()).
        userSettingsManagerService.showStoryDecadeFacetFilter$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.facetFamilies[StoryFilterFamilyType.DecadeInStory].isAllowedToBeShown = value;
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });
        userSettingsManagerService.showStoryYearFacetFilter$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.facetFamilies[StoryFilterFamilyType.YearInStory].isAllowedToBeShown = value;
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });
        userSettingsManagerService.showStoryUSStateFacetFilter$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.facetFamilies[StoryFilterFamilyType.StateInStory].isAllowedToBeShown = value;
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });
        userSettingsManagerService.showStoryOrganizationFacetFilter$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.facetFamilies[StoryFilterFamilyType.Organization].isAllowedToBeShown = value;
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });
        userSettingsManagerService.showStoryJobTypeFacetFilter$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.facetFamilies[StoryFilterFamilyType.JobType].isAllowedToBeShown = value;
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });
        userSettingsManagerService.showStoryDecadeOfBirthFacetFilter$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].isAllowedToBeShown = value;
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });

        this.minYearAllowed = environment.firstInterviewYear;

        this.searchFormService.setSearchOptions(new SearchFormOptions(false, this.globalState.NOTHING_CHOSEN, this.globalState.NO_ACCESSION_CHOSEN, false));

        playlistManagerService.myClips$.pipe(takeUntil(this.ngUnsubscribe)).subscribe((value) => {
            this.myClips = value;
            if (this.showingMyClipsSet) {
                this.getIDListStoriesPage(this.playlistManagerService.MyClipsAsString(), this.myCurrentPage, this.myCurrentPageSize);
            }
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        });
    }

    private initializeFacetFamilies() {
        var oneFamilyContainer: FacetFamilyContainer;
        // Get signalling set up and cleared regarding focus movement.
        for (var i = 0; i < StoryFilterFamilyTypeCount; i++) {
            oneFamilyContainer = new FacetFamilyContainer();
            this.facetFamilies.push(oneFamilyContainer);
        }
        // Initialize each family, with "None" not really used.
        this.facetFamilies[StoryFilterFamilyType.None].facets = null;
        this.facetFamilies[StoryFilterFamilyType.None].isAllowedToBeShown = false; // always false
        this.facetFamilies[StoryFilterFamilyType.None].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.None].title = "N/A";
        this.facetFamilies[StoryFilterFamilyType.None].nameForLabel = "";
        this.facetFamilies[StoryFilterFamilyType.None].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.None].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.Category].facets = [];
        this.facetFamilies[StoryFilterFamilyType.Category].isAllowedToBeShown = false; // for ScienceMakers, always hidden
        this.facetFamilies[StoryFilterFamilyType.Category].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.Category].title = "Category";
        this.facetFamilies[StoryFilterFamilyType.Category].nameForLabel = "Category";
        this.facetFamilies[StoryFilterFamilyType.Category].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.Category].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.Gender].facets = [];
        this.facetFamilies[StoryFilterFamilyType.Gender].isAllowedToBeShown = true; // always shown
        this.facetFamilies[StoryFilterFamilyType.Gender].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.Gender].title = "Gender";
        this.facetFamilies[StoryFilterFamilyType.Gender].nameForLabel = "Gender";
        this.facetFamilies[StoryFilterFamilyType.Gender].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.Gender].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.StateInStory].facets = [];
        this.facetFamilies[StoryFilterFamilyType.StateInStory].isAllowedToBeShown = false; // changes with userSettingsManagerService.showStoryUSStateFacetFilter
        this.facetFamilies[StoryFilterFamilyType.StateInStory].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.StateInStory].title = "U.S. State";
        this.facetFamilies[StoryFilterFamilyType.StateInStory].nameForLabel = "U.S. State";
        this.facetFamilies[StoryFilterFamilyType.StateInStory].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.StateInStory].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.Organization].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.Organization].isAllowedToBeShown = false; // changes with userSettingsManagerService.showStoryOrganizationFacetFilter
        this.facetFamilies[StoryFilterFamilyType.Organization].title = "Organization";
        this.facetFamilies[StoryFilterFamilyType.Organization].nameForLabel = "Organization";
        this.facetFamilies[StoryFilterFamilyType.Organization].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.Organization].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].isAllowedToBeShown = false; // changes with userSettingsManagerService.showStoryDecadeFacetFilter
        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].title = "Decade";
        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].nameForLabel = "Decade";
        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.YearInStory].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.YearInStory].isAllowedToBeShown = false; // changes with userSettingsManagerService.showStoryYearFacetFilter
        this.facetFamilies[StoryFilterFamilyType.YearInStory].title = "Year";
        this.facetFamilies[StoryFilterFamilyType.YearInStory].nameForLabel = "Year";
        this.facetFamilies[StoryFilterFamilyType.YearInStory].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.YearInStory].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.JobType].facets = [];
        this.facetFamilies[StoryFilterFamilyType.JobType].isAllowedToBeShown = false; // changes with userSettingsManagerService.showStoryJobTypeFacetFilter
        this.facetFamilies[StoryFilterFamilyType.JobType].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.JobType].title = "Job Type";
        this.facetFamilies[StoryFilterFamilyType.JobType].nameForLabel = "Job";
        this.facetFamilies[StoryFilterFamilyType.JobType].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.JobType].signalFocusToFamilyParent = false;

        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets = [];
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].isAllowedToBeShown = false; // changes with userSettingsManagerService.showStoryDecadeOfBirthFacetFilter
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].isOpened = false;
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].title = "Decade of Birth";
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].nameForLabel = "Decade of Birth";
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].signalItemToFocus = "";
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].signalFocusToFamilyParent = false;
    }

    // Here is the definitive list for routing based on story set type:
    // (For all types:  type for type, pg for page, pgS for page size, sID for selected story ID (what to highlight/page into view, if anything).)
    // ---
    // StorySetType.BiographyCollection: (formerly here, but now moved to its own component, biography-storyset as it held other info)
    // ---
    // StorySetType.MyClipsSet:
    // Needed:  A cached list of "my clips" stories in a global state (see playlistManagerService).
    // ---
    // StorySetType.GivenIDSet:
    // Needed:  Comma-separated ID list as parameter IDList required.
    // ---
    // StorySetType.TextSearch:
    // Needed: q for query.
    // ---
    // StorySetType.TagSearch:
    // Needed: q for query which is actually a comma-separated list of tag identifiers.
    //
    // Furthermore, the notice that this route should be showing a filter menu interface exclusively is controlled by another route argument:
    // menu ('1' for on, anything else or no argument at all for off)
    ngOnInit() {
        // NOTE: this lead-in code is not called if only the arguments change for the page /stories/args -- see params.forEach for when parameters change.
        this.facetFamilies[StoryFilterFamilyType.StateInStory].isAllowedToBeShown = this.userSettingsManagerService.currentShowStoryUSStateFacetFilter();
        this.facetFamilies[StoryFilterFamilyType.DecadeInStory].isAllowedToBeShown = this.userSettingsManagerService.currentShowStoryDecadeFacetFilter();
        this.facetFamilies[StoryFilterFamilyType.YearInStory].isAllowedToBeShown = this.userSettingsManagerService.currentShowStoryYearFacetFilter();
        this.facetFamilies[StoryFilterFamilyType.Organization].isAllowedToBeShown = this.userSettingsManagerService.currentShowStoryOrganizationFacetFilter();
        this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].isAllowedToBeShown = this.userSettingsManagerService.currentShowStoryDecadeOfBirthFacetFilter();
        this.facetFamilies[StoryFilterFamilyType.JobType].isAllowedToBeShown = this.userSettingsManagerService.currentShowStoryJobTypeFacetFilter();

        this.setStorySearchSortFieldOptions();
        this.myCurrentStorySearchSorting = this.globalState.StorySearchSortingPreference;
        this.myClips = this.playlistManagerService.initializeMyClips();

        this.route.params.forEach((params: Params) => {
            var givenPageSize: number = this.globalState.StoryPageSize;
            var givenPageIndicator: number = 1;
            var isFilterForcedUpdate: boolean = false;

            if (params['ffu'] !== undefined && params['ffu'] == "1")
                isFilterForcedUpdate = true;

            // Support paging across all types as well:
            if (params['pg'] !== undefined) {
                var candidatePageIndicator = +params['pg'];
                if (candidatePageIndicator != null && candidatePageIndicator > 0)
                    givenPageIndicator = candidatePageIndicator; // 1-based indicator used, so first page is at page 1
            }
            if (params['pgS'] !== undefined) {
                var candidatePageSize = +params['pgS'];
                if (candidatePageSize != null && candidatePageSize > 0)
                    givenPageSize = candidatePageSize;
            }

            // Determine if filter-menu option is on or not
            if (params['menu'] !== undefined && !isNaN(+params['menu']))
                this.showingFilterMenu = (+params['menu'] == 1);
            else
                this.showingFilterMenu = false;

            this.needToggleDetails = false;

            // Determine current "state" of the page (remember, this code "fires" if only parameters change) to see if there is really a need for lots of work,
            // e.g., for getting a new fetch of HistoryMakers meeting some criteria.  It may be, for example, that the filter menu was opened, adjusted little or
            // nothing, and now closes, and there is not really a need for any fetch of different HistoryMakers because the criteria remained the same.
            // So, do NOT change the this.___ state of things yet (aside from this.showingFilterMenu):
            // first collect the "new" state of things for a comparison...
            var newCurrentQuery: Nullable<string> = null;
            var sortOrderChanged: boolean = false;
            var searchStoryTitleOnlyFlag: boolean = this.globalState.SearchTitleOnly;
            var searchStoryTranscriptOnlyFlag: boolean = this.globalState.SearchTranscriptOnly;
            var interviewYearFilterToUse: string = "";
            var anticipatedView: ViewState = this.viewStateSignal();

            var anticipatedParentBiographyIDForSearch: number = this.globalState.NOTHING_CHOSEN;
            var anticipatedParentAccessionForSearch = this.globalState.NO_ACCESSION_CHOSEN;
            var newSpec: string = "";

            if (params['spec'] !== undefined) {
                newSpec = params['spec'];
                if (newSpec.trim().length == 0)
                    newSpec = ""; // up front throw out an all-whitespace spec as a non-spec signified by empty string
            }
            // else newSpec remains ""

            if (params['mv'] != undefined && params['mv'] == "1") {
                anticipatedView = ViewState.AsMap;
            }
            else {
                if (params['tv'] != undefined && params['tv'] == "1") {
                    anticipatedView = ViewState.AsText;
                }
                else { // no specific parameters defining a view defaults to AsGrid (i.e., "cards")
                    anticipatedView = ViewState.AsGrid;
                }
            }

            if (params['so'] !== undefined  && !isNaN(+params['so'])) {
                var candidateSortOrder:number = +params['so'];
                if (candidateSortOrder >= 0 && this.storySearchSortFields && candidateSortOrder < this.storySearchSortFields.length) {
                  sortOrderChanged = this.updateStorySearchSorting(candidateSortOrder);
                }
            }

            // Based on anticipatedType, check for certain parameters to determine if story set content/context changes.
            // If so, there will be more work to refresh/refill the story set; if not, such as on a view-only change from
            // text to map perhaps, then less work will be done.
            // NOTE: the required "type" is part of the route (see storyset.routing.ts for how this value gets the "type" key).
            var anticipatedType: StorySetType = params['type']; // e.g., StorySetType.TextSearch for text query, etc.
            var refreshNeededBasedOnStorySetTypeInfoUpdate: boolean = false; // long-winded name to track when specific storyset type parameters change significantly

            if (anticipatedType == StorySetType.TextSearch) {
                if (params['sT'] !== undefined)
                    searchStoryTitleOnlyFlag = (params['sT'] == "1");
                if (params['sS'] !== undefined)
                    searchStoryTranscriptOnlyFlag = (params['sS'] == "1");
                // Also allow additional interview year filtering (which may be empty, i.e., not used)
                if (params['iy'] !== undefined)
                    interviewYearFilterToUse = params['iy'];

                if (params['ip'] !== undefined && !isNaN(+params['ip']) && params['ia'] !== undefined) {
                    // Set up for a search "inside of a person" i.e., just that person's stories can be returned.
                    anticipatedParentBiographyIDForSearch = +params['ip'];
                    anticipatedParentAccessionForSearch = params['ia'];
                }

                if (searchStoryTitleOnlyFlag != this.myCurrentSearchTitleOnlyFlag || searchStoryTranscriptOnlyFlag != this.myCurrentSearchTranscriptOnlyFlag ||
                  interviewYearFilterToUse != this.myCurrentInterviewYearRangeFilter ||
                  anticipatedParentBiographyIDForSearch != this.myCurrentSearchParentBiographyID ||
                  anticipatedParentAccessionForSearch != this.myCurrentSearchParentAccession) {
                    refreshNeededBasedOnStorySetTypeInfoUpdate = true; // insist on full refresh later!
                    this.myCurrentSearchTitleOnlyFlag = searchStoryTitleOnlyFlag;
                    this.myCurrentSearchTranscriptOnlyFlag = searchStoryTranscriptOnlyFlag;
                    this.myCurrentInterviewYearRangeFilter = interviewYearFilterToUse;
                    // Set search context arguments regarding parent (i.e., search within one person) to match was is in parameters line
                    this.myCurrentSearchParentBiographyID = anticipatedParentBiographyIDForSearch;
                    this.myCurrentSearchParentAccession = anticipatedParentAccessionForSearch;
                }

                // NOTE:  q is expected; logic appears below to back out of text search if newCurrentQuery == ""
                if (params['q'] !== undefined)
                    newCurrentQuery = this.globalState.restorePlusAsNeeded(params['q']);
                else
                    newCurrentQuery = "";
            }
            else if (anticipatedType == StorySetType.TagSearch) {
                // NOTE:  q is expected; logic appears below to back out of tag search if newCurrentQuery == ""
                if (params['q'] !== undefined)
                    newCurrentQuery = params['q'];
                else
                    newCurrentQuery = "";
            }

            if (isFilterForcedUpdate || refreshNeededBasedOnStorySetTypeInfoUpdate || this.myType != anticipatedType ||
                sortOrderChanged || newCurrentQuery != this.myCurrentQuery ||
                this.myCurrentPage != givenPageIndicator || this.myCurrentPageSize != givenPageSize ||
                this.specStringFromActiveFacets() != newSpec) {
                // A re-fetch of story set is needed because context changed in some way.
                // Update context in this... for query and page state and view (with sort order already updated and noted via sortOrderChanged)
                this.myType = anticipatedType;
                this.transcriptQueryContext = null;
                this.showingMyClipsSet = (anticipatedType == StorySetType.MyClipsSet);
                this.myCurrentFilterSpec = newSpec;

                this.myCurrentQuery = newCurrentQuery;

                if (this.viewStateSignal() != anticipatedView)
                    this.viewStateSignal.set(anticipatedView);

                this.allowIDSetCopy = false; // turned on rarely, when loading a nonzero set of potentially filtered StorySetType.GivenIDSet items that includes something not in My Clips already

                if (anticipatedType == StorySetType.MyClipsSet || anticipatedType == StorySetType.GivenIDSet) {
                    // If this.showingMyClipsSet, then ID list is via playlistManagerService.
                    // Else, ID list is via parameter IDList.
                    var IDListToLoad: string;
                    if (this.showingMyClipsSet) {
                        IDListToLoad = this.playlistManagerService.MyClipsAsString();
                    }
                    else {
                        if (params['IDList'] !== undefined) {
                            IDListToLoad = params['IDList'];
                        }
                        else
                            IDListToLoad = "";
                    }
                    this.givenIDList = IDListToLoad;
                    if (params['ListTitle'] !== undefined)
                      this.givenIDListTitle = decodeURIComponent(params['ListTitle']);
                    else
                      this.givenIDListTitle = "";

                    // NOTE: for empty ID list, logic exists within getIDListStoriesPage to report "none yet" message;
                    // it makes use of this.showingMyClipsSet:
                    this.getIDListStoriesPage(IDListToLoad, givenPageIndicator, givenPageSize);
                }
                else if (this.myType == StorySetType.TagSearch) {
                    if (this.myCurrentQuery == null || this.myCurrentQuery.trim().length == 0) {
                        this.myCurrentQuery = null;
                        this.setInterfaceForEmptyStorySet(givenPageSize, "");
                    }
                    else
                        this.getTagSearchResultsPage(givenPageIndicator, givenPageSize);
                }
                else if (this.myType == StorySetType.TextSearch) {
                    // Rest of search context already set earlier, e.g., this.myCurrentQuery to newCurrentQuery,
                    // this.myCurrentSearchParentBiographyID to an ID of a person to search into, etc.
                    if (this.myCurrentQuery == null || this.myCurrentQuery.trim().length == 0) {
                        this.myCurrentQuery = null;
                        this.setInterfaceForEmptyStorySet(givenPageSize, "");
                    }
                    else {
                        // TODO: Decide if further routing or interface support is needed when a search within stories of a given person is done.
                        // It may be enough to see only results from one person to cue in what happened, so for now no other interface titling/cues are used.
                        if (this.myCurrentSearchParentBiographyID != this.globalState.NOTHING_CHOSEN) {
                            // Do a search "inside of a person" i.e., just that person's stories can be returned.
                            this.getTextSearchResultsPage(givenPageIndicator, givenPageSize);

                            // Also, get some details on the person to allow for more than just a default "one person" when describing
                            // results as in "No stories found matching within one person: query" or "8 stories matching within one person: query"
                            this.biographyStorySetService.getStoriesInBiography(this.myCurrentSearchParentAccession).pipe(takeUntil(this.ngUnsubscribe))
                            .subscribe(
                              bioDetail => {
                                  if (bioDetail != null) {
                                      this.myCurrentSearchParentPreferredName = bioDetail.preferredName;
                                      this.UpdatePageTitle(givenPageIndicator, givenPageSize);
                                  }
                                  else {
                                      // No biography details available, so leave as is with generic "one person" used when this.myCurrentSearchParentPreferredName == ""
                                      this.myCurrentSearchParentPreferredName = "";
                                  }
                                  this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
                                }
                            );
                        }
                        else // no search inside a person, just a regular text search across all stories
                            this.getTextSearchResultsPage(givenPageIndicator, givenPageSize);
                    }
                }
            }
            else if (this.viewStateSignal() != anticipatedView) {
                // Change view (e.g., grid/text/map)
                this.updateViewOptions(anticipatedView, true); // changes titling, etc., based on changed view -- note that the check to viewStateSignal() already been done
            }
            else {
                // Contents and context in hand already: check if there is any pending focus signalling to follow
                // to focus a new element (e.g., from close filter button to open filter button or vice versa).
                this.setFocusAsNeeded();
            }
        });
    }

    private initializeUSStateCounts(addFilterPrefixToMapKey: boolean) {
        var keyTitle, keyEntitySingular, keyEntityPlural: string;
        var count: number[];

        if (addFilterPrefixToMapKey) {
            keyTitle = "States Mentioned in Filtered Stories";
            keyEntitySingular = "filtered story";
            keyEntityPlural = "filtered stories";
        }
        else {
            keyTitle = "States Mentioned in Stories";
            keyEntitySingular = "story";
            keyEntityPlural = "stories";
        }
        count = [];
        for (var i = 0; i <= 51; i++)
            count.push(0);
        this.USStateDistribution = new USMapDistribution(count, "U.S. State", 0, keyTitle, keyEntitySingular, keyEntityPlural, "", 
            "discuss", "discusses", "Discussed in", null, ""); // update keyEntitySetCount (now 0) later when this.USStateDistribution region counts are updated
    }

    thinToGivenPage(givenStories: Nullable<Story[]>, givenPage: number, givenPageSize: number): Nullable<Story[]> {
        var retSet:Nullable<Story[]> = null;
        if (givenStories != null) {
            // Possibly thin down based on the paging information but always set retSet to a subset (or all of) givenStories.

            // Want to keep items 0 to givenSize - 1 if on page 1, givenSize to (givenSize*2) - 1 if on page 2, ...,
            // i.e., keeping items (givenPage - 1) * givenPageSize to (givenPage * givenPageSize) - 1
            if (givenPage < 1 || (givenPage - 1) * givenPageSize >= givenStories.length)
                retSet = null; // clear out results - page data invalid or is past the number of results we have
            else {
                retSet = givenStories.slice((givenPage - 1) * givenPageSize, givenPage * givenPageSize);
            }
        }
        return retSet;
    }

    public updateViewOptions(anticipatedView: ViewState, isCheckAlreadyDone: boolean) {
        if (isCheckAlreadyDone || anticipatedView != this.viewStateSignal()) {
            this.viewStateSignal.set(anticipatedView);
            // Update title, which is dependent on the view state:
            this.initTitleForPage();
        }
    }

    public setViewOptionsInFilterMenu(eventCode: string, comingFromPicOption: boolean, comingFromTextOption: boolean) {
        if (comingFromPicOption) {
            // Next is text, back is map, current is pic grid.
            if (eventCode == "ArrowDown" || eventCode == "ArrowRight") {
                this.focusPicViewInFilterMenuOption(false, true); // set "text"
            }
            else if (eventCode == "ArrowUp" || eventCode == "ArrowLeft")
                this.focusPicViewInFilterMenuOption(false, false); // set "map"
            else if (eventCode == " " || eventCode == "Enter")
                this.updateViewOptions(ViewState.AsGrid, false);
        }
        else if (comingFromTextOption) {
            // Next is map, back is pic, current is text.
            if (eventCode == "ArrowDown" || eventCode == "ArrowRight")
                this.focusPicViewInFilterMenuOption(false, false); // set "map"
            else if (eventCode == "ArrowUp" || eventCode == "ArrowLeft")
                this.focusPicViewInFilterMenuOption(true, false); // set "pic"
            else if (eventCode == " " || eventCode == "Enter")
                this.updateViewOptions(ViewState.AsText, false);
        }
        else {
            // Next is pic, back is text, current is map.
            if (eventCode == "ArrowDown" || eventCode == "ArrowRight")
                this.focusPicViewInFilterMenuOption(true, false); // set "pic"
            else if (eventCode == "ArrowUp" || eventCode == "ArrowLeft")
                this.focusPicViewInFilterMenuOption(false, true); // set "text"
            else if (eventCode == " " || eventCode == "Enter")
                this.updateViewOptions(ViewState.AsMap, false);
        }
    }

    public setViewOptions(eventCode: string, comingFromPicOption: boolean, comingFromTextOption: boolean) {
        if (comingFromPicOption) {
            // Next is text, back is map, current is pic grid.
            if (eventCode == "ArrowDown" || eventCode == "ArrowRight")
                this.focusPicViewOption(false, true); // set "text"
            else if (eventCode == "ArrowUp" || eventCode == "ArrowLeft")
                this.focusPicViewOption(false, false); // set "map"
            else if (eventCode == " " || eventCode == "Enter")
                this.updateViewOptions(ViewState.AsGrid, false);
        }
        else if (comingFromTextOption) {
            // Next is map, back is pic, current is text.
            if (eventCode == "ArrowDown" || eventCode == "ArrowRight")
                this.focusPicViewOption(false, false); // set "map"
            else if (eventCode == "ArrowUp" || eventCode == "ArrowLeft")
                this.focusPicViewOption(true, false); // set "pic"
            else if (eventCode == " " || eventCode == "Enter")
                this.updateViewOptions(ViewState.AsText, false);
        }
        else {
            // Next is pic, back is text, current is map.
            if (eventCode == "ArrowDown" || eventCode == "ArrowRight")
                this.focusPicViewOption(true, false); // set "pic"
            else if (eventCode == "ArrowUp" || eventCode == "ArrowLeft")
                this.focusPicViewOption(false, true); // set "text"
            else if (eventCode == " " || eventCode == "Enter")
                this.updateViewOptions(ViewState.AsMap, false);
        }
    }

    private focusPicViewInFilterMenuOption(settingPicStampFocus: boolean, settingTextStampFocus: boolean) {
        if (settingPicStampFocus) { // set focus to radioGroup1_Pic
            const radioGroup1_Pic = this.radioGroup1_Pic();
            if (radioGroup1_Pic && radioGroup1_Pic.nativeElement)
                radioGroup1_Pic.nativeElement.focus();
        }
        else if (settingTextStampFocus) { // set focus to radioGroup1_Text
            const radioGroup1_Text = this.radioGroup1_Text();
            if (radioGroup1_Text && radioGroup1_Text.nativeElement)
                radioGroup1_Text.nativeElement.focus();
        }
        else { // set focus to radioGroup1_Map
            const radioGroup1_Map = this.radioGroup1_Map();
            if (radioGroup1_Map && radioGroup1_Map.nativeElement)
                radioGroup1_Map.nativeElement.focus();
        }
    }

    private focusPicViewOption(settingPicStampFocus: boolean, settingTextStampFocus: boolean) {
        if (settingPicStampFocus) { // set focus to radioGroup2_Pic
            const radioGroup2_Pic = this.radioGroup2_Pic();
            if (radioGroup2_Pic && radioGroup2_Pic.nativeElement)
                radioGroup2_Pic.nativeElement.focus();
        }
        else if (settingTextStampFocus) { // set focus to radioGroup2_Text
            const radioGroup2_Text = this.radioGroup2_Text();
            if (radioGroup2_Text && radioGroup2_Text.nativeElement)
                radioGroup2_Text.nativeElement.focus();
        }
        else { // set focus to radioGroup2_Map
            const radioGroup2_Map = this.radioGroup2_Map();
            if (radioGroup2_Map && radioGroup2_Map.nativeElement)
                radioGroup2_Map.nativeElement.focus();
        }
    }

    openMyExportMyClipsModalForm() {
        if (this.myStoryList && this.myStoryList.length > 0)
            // extra check to only bother with an export if there is something to export
            this.playlistManagerService.triggerMyClipsExportForm();
    }

    openMyClearMyClipsModalForm() {
      if (this.myStoryList && this.myStoryList.length > 0)
          // extra check to only bother with confirmation of clearing My Clips if there is something to clear
          this.playlistManagerService.triggerMyClipsConfirmClearingForm();
    }

    openMyInputClipsModalForm() {
      this.playlistManagerService.triggerClipsLoadForm();
    }

    reorderMyClips() {
      // Make sure all signals are cleared regarding focus.  Any new focus decisions are made based on pending flags,
      // not signal flags, so simplify bookkeeping and just have all signals cleared before routing.
      this.clearSignalsForCurrentFocusSetting();
      this.router.navigate(['/reorderMyClips']);
    }

    private getIDListStoriesPage(IDListToLoad: string, givenPage: number, givenPageSize: number) {
        // NOTE: assumes this.showingMyClipsSet is true iff id list is to be considered a "my clips" set.
        // Override title if it is true.
        if (IDListToLoad.length > 0) {
            if (this.showingMyClipsSet)
                this.titleForStorySet = "My Clips... (in progress)";
            else
                this.titleForStorySet = "Searching... (in progress)";
            this.screenReaderSummaryTitle = "ScienceMaker Story Set, Search Pending";

            var titleLabelStoryModifier: string = "";
            var searchableFacetSpec: SearchableFacetSpecifier = this.computeFacetArguments(this.myCurrentFilterSpec);
            var addFilterPrefixToMapKey:boolean = this.nonEmptyFacetSpecification(searchableFacetSpec);
            if (addFilterPrefixToMapKey)
                titleLabelStoryModifier = "filtered ";
            if (this.showingMyClipsSet)
              titleLabelStoryModifier += "\"My Clips\"";
            else
            {
              if (this.givenIDListTitle.length == 0)
                titleLabelStoryModifier += "\"Story Set\"";
            }
            this.totalStoriesFound = 0; // typically is reassigned later with a service subscription

            this.idSearchService.getIDSearch(IDListToLoad, givenPage, givenPageSize,
                searchableFacetSpec.genderFacetSpec, searchableFacetSpec.birthDecadeFacetSpec, searchableFacetSpec.makerFacetSpec,
                searchableFacetSpec.jobFacetSpec, searchableFacetSpec.regionUSStateFacetSpec, searchableFacetSpec.organizationFacetSpec,
                searchableFacetSpec.namedDecadeFacetSpec, searchableFacetSpec.namedYearFacetSpec)
                .pipe(takeUntil(this.ngUnsubscribe)).subscribe(retSet => {
                    this.globalState.matchSetContext = null; // no match terms for matching on story IDs
                    this.isSortableSet = false; // no sorting on ID lists

                    this.myStoryList = this.thinToGivenPage(retSet.stories, givenPage, givenPageSize);

                    if (this.myStoryList != null) {
                        this.totalStoriesFound = retSet.count;
                    }
                    else {
                        this.totalStoriesFound = 0;
                    }
                    if (!this.showingMyClipsSet) {
                        if (this.totalStoriesFound > 0) {
                            // Do some work needing the numeric IDs of My Clips:
                            var allInMyClipsAlready: boolean = false;
                            if (this.myClips)
                            {
                                var myClipsAsIDSet: number[] = this.playlistManagerService.MyClipsAsIDSet();
                                allInMyClipsAlready = true; // assume all are in My Clips until proven otherwise
                                // If there is at least one ID NOT in My Clips, allow a "Add to My Clips" UI option later in the route that will be navigated.
                                for (var i: number = 0; i < retSet.stories.length && allInMyClipsAlready; i++) {
                                    if (myClipsAsIDSet.indexOf(retSet.stories[i].document.storyID) == -1)
                                        // Found something not in My Clips; mark that!
                                        allInMyClipsAlready = false;
                                }
                            }
                            this.allowIDSetCopy = !allInMyClipsAlready; // if we have something NOT in My Clips, then allow the ID set copy UI to show
                        }
                        // else this.allowIDSetCopy remains false
                    }
                    // else this.allowIDSetCopy remains false

                    var titleSuffix: string = "";
                    if (this.givenIDListTitle.length > 0)
                      titleSuffix = ", " + this.givenIDListTitle;

                    this.initializeUSStateCounts(addFilterPrefixToMapKey);
                    this.calcTitleAndEnablePaging(givenPage, givenPageSize, titleLabelStoryModifier, titleSuffix);
                    this.processFacetsFromService(this.totalStoriesFound, retSet.facets, searchableFacetSpec);
                    // Finally, focus can be set because we have our context and content.
                    this.setFocusAsNeeded();
                    this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
                },
                error => { // give up
                    this.setInterfaceForEmptyStorySet(givenPageSize, "");
                    this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
                });
        }
        else {
            var msg: string;
            if (this.showingMyClipsSet) {
                msg = '0 "My Clips" stories'; // make sure this is consistent with title string format used elsewhere with this.showingMyClipsSet
                this.titleForStorySet = msg;
            }
            else
                msg = "No story IDs were given, so no stories shown."
            this.setInterfaceForEmptyStorySet(givenPageSize, msg);
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
        }
    }

    private setFocusAsNeeded() {
        var focusSetElsewhere: boolean = false;

        if (this.pending_focusIntoMapRegionList) {
            // Check on focus within the map's list of regions.
            this.signalFocusToRegionListItemID = this.myUSMapManagerService.currentRegionIDToFocus();
            if (this.signalFocusToRegionListItemID && this.signalFocusToRegionListItemID.length > 0) {
                focusSetElsewhere = true; // will focus to region list item within the map UI  
            } 
        }
        else
            this.signalFocusToRegionListItemID = ""; // clear any prior signal to focus to region list item because something else will be focused on instead

        if (!focusSetElsewhere) {
            if (this.pending_focusOnPageOneButton) {
                this.signalFocusToPageOne = true;
                focusSetElsewhere = true;
            }
            else if (this.pending_focusOnFinalPageButton) {
                this.signalFocusToFinalPage = true;
                focusSetElsewhere = true;
            }
            else if (this.pending_focusOnCloseFilterButton) {
                this.signalFocusToCloseFilterButton = true;
                focusSetElsewhere = true;
            }
            else if (this.pending_focusOnOpenFilterButton) {
                this.signalFocusToOpenFilterButton = true;
                focusSetElsewhere = true;
            }
            else if (this.pending_removeFilterButtonIndicator >= 0 &&
                this.hasActiveFacet()) {
                if (this.pending_removeFilterButtonIndicator >= this.activeFacets.length)
                    this.signalFocusToRemoveFilterButtonIndicator = this.activeFacets.length - 1;
                else
                    this.signalFocusToRemoveFilterButtonIndicator = this.pending_removeFilterButtonIndicator;
                focusSetElsewhere = true;
            }
            else if (this.pending_focusToFirstShownFilterFamily) {
                var facetFamilyLengthCheck: number;
                for (var i = 0; i < StoryFilterFamilyTypeCount; i++) {
                    facetFamilyLengthCheck = this.facetFamilies[i].facets?.length ?? 0;  // if facets for index i null or undefined, treat as length of 0 for this check
                    if (this.facetFamilies[i].isAllowedToBeShown && facetFamilyLengthCheck > 0) {
                        // Found one to focus!  Set its flag.
                        this.facetFamilies[i].signalFocusToFamilyParent = true;
                        focusSetElsewhere = true;
                        break; // focus on first one only, of course, so break out of loop
                    }
                }
            }
            else if (this.pending_storyFilterFamily != StoryFilterFamilyType.None &&
            this.pending_storyFilterValue != "") {
                // Signal that the filter within this family with value pending_storyFilterValue is to be focused.
                this.facetFamilies[this.pending_storyFilterFamily].signalItemToFocus = this.pending_storyFilterValue;

                focusSetElsewhere = true;
            }
        }

        // Check on scroll and focus to selected story item once everything is set up, but only do focus/scroll action
        // if focus is not set to something else above.
        var selectedItem: number = this.userSettingsManagerService.currentStoryIDToFocus();
        if (selectedItem != this.globalState.NOTHING_CHOSEN) {
            if (!focusSetElsewhere) {
                this.signalFocusToStoryID = selectedItem; // can focus to story item because nothing else was picked earlier
                focusSetElsewhere = true;
            }

            // Once used, or once something else was focused on via "focusSetElsewhere", clear the story id to focus.
            this.userSettingsManagerService.updateStoryIDToFocus(this.globalState.NOTHING_CHOSEN);
        }

        // Forget some signalling to other routes, given this context of "Story Set" such as there is no selected biography.
        this.userSettingsManagerService.updateBioIDToFocus(this.globalState.NO_ACCESSION_CHOSEN); // no single biography context

        // Finally, if focus is not set earlier, do so now to the title as a default:
        if (this.globalState.IsInternalRoutingWithinSPA) {
            this.globalState.IsInternalRoutingWithinSPA = false;
            if (!focusSetElsewhere) {
                // Set default focus to the title for this route, since we did internally route
                // in the SPA (single page application)
                // (as it is the target for skip-to-main content as well)
                this.signalFocusToTitle = true;
            }
        }

        this.clearPendingFocusInstructions();
    }

    private clearPendingFocusInstructions() {
        // Clean up "pending" status so that it will not leak into any future pending/routing/signalling activity.
        // This is the "pending" which changes signals for what to focus on, not the signals themselves which need to remain
        // so that upon component construction the right control gets focused.  Clearing signals happens right before route navigation.
        // Clearing "pending" happens after the pending instructions are all considered.
        this.pending_focusOnPageOneButton = false;
        this.pending_focusOnFinalPageButton = false;
        this.pending_focusOnOpenFilterButton = false;
        this.pending_focusOnCloseFilterButton = false;
        this.pending_removeFilterButtonIndicator = -1;
        this.pending_focusToFirstShownFilterFamily = false;
        this.pending_storyFilterFamily = StoryFilterFamilyType.None;
        this.pending_storyFilterValue = "";
        this.pending_focusIntoMapRegionList = false;
    }

    private computeFacetArguments(filterSpecToUse: string): SearchableFacetSpecifier {
        // Very specific helper function, where given argument is a dash-separated N-value list with N == SearchableFacetSpecifier.FACET_COUNT if not empty
        // for gender, maker, job, birth decade, region (U.S. state), organization facet specifications, etc.  If given argument does not parse as such or is empty,
        // return an empty SearchableFacetSpecifier with all fields set to "".
        var retVal: SearchableFacetSpecifier = new SearchableFacetSpecifier("", "", "", "", "", "", "", ""); // default each individual spec to empty

        if (filterSpecToUse.length > 0) {
            var filterPieces: string[] = filterSpecToUse.split("-");
            if (filterPieces.length == SearchableFacetSpecifier.FACET_COUNT) {
                retVal.genderFacetSpec = filterPieces[0];
                retVal.makerFacetSpec = filterPieces[1];
                retVal.jobFacetSpec = filterPieces[2];
                retVal.birthDecadeFacetSpec = filterPieces[3];
                retVal.regionUSStateFacetSpec = filterPieces[4];
                retVal.organizationFacetSpec = filterPieces[5];
                retVal.namedDecadeFacetSpec = filterPieces[6];
                retVal.namedYearFacetSpec = filterPieces[7];
            }
        }
        return retVal;
    }

    private suffixForTitleLabel(): string {
        var retVal: string = "";

        if (this.myCurrentInterviewYearRangeFilter != null) {
            var readableDateRange: string = this.readableStringForInterviewYearRange();
            if (readableDateRange.length > 0)
              retVal += " interviewed " + readableDateRange; // date range made sense, so use it
        }
        if (this.myCurrentQuery != null && this.myCurrentQuery.length > 0 && this.myCurrentQuery != "*") {
            retVal += " matching";
            if (this.myCurrentSearchTitleOnlyFlag)
                retVal += " in title";
            else if (this.myCurrentSearchTranscriptOnlyFlag)
                retVal += " in transcript";

            if (this.myCurrentSearchParentBiographyID != this.globalState.NOTHING_CHOSEN)
            {
                if (this.myCurrentSearchParentPreferredName != "")
                    retVal += " within " + this.myCurrentSearchParentPreferredName;
                else
                    retVal += " within one person";
            }
            retVal += ": " + this.myCurrentQuery;
        }
        else {
            // Even without a query, there could be the "within" a person modifier, as in search all stories * within a person perhaps with filters
            if (this.myCurrentSearchParentBiographyID != this.globalState.NOTHING_CHOSEN)
            {
                if (this.myCurrentSearchParentPreferredName != "")
                    retVal += " within " + this.myCurrentSearchParentPreferredName;
                else
                    retVal += " within one person";
            }
        }
        return retVal;
    }

    private UpdatePageTitle(givenPage: number, givenPageSize: number) {
        if (this.myCurrentTitleForTextSearchPending)
            return; // do not stomp on ongoing work within getTextSearchResultsPage to title the page based on text search that's pending

        // NOTE:  assumes range for givenPage is legal: [1, maxPagesNeeded].
        var titleLabelStoryModifier: string = "";
        var searchableFacetSpec: SearchableFacetSpecifier = this.computeFacetArguments(this.myCurrentFilterSpec);
        if (this.nonEmptyFacetSpecification(searchableFacetSpec))
            titleLabelStoryModifier = "filtered";
        var titleLabelSuffix: string = this.suffixForTitleLabel();

        this.calcTitleAndEnablePaging(givenPage, givenPageSize, titleLabelStoryModifier, titleLabelSuffix);
    }

    private getTextSearchResultsPage(givenPage: number, givenPageSize: number) {

        this.myCurrentTitleForTextSearchPending = true;
        this.titleForStorySet = "Searching... (in progress)";
        this.screenReaderSummaryTitle = "ScienceMaker Story Set, Search Pending";

        // NOTE:  assumes range for givenPage is legal: [1, maxPagesNeeded].
        // Assumes myCurrentQuery are set appropriately to do the query as expected.
        // Also, myCurrentSearchTitleOnlyFlag and myCurrentSearchTranscriptOnlyFlag and myCurrentSearchParentBiographyID
        // and myCurrentInterviewYearRangeFilter.
        var titleLabelStoryModifier: string = "";
        var titleLabelSuffix: string = "";
        var searchableFacetSpec: SearchableFacetSpecifier = this.computeFacetArguments(this.myCurrentFilterSpec);
        var addFilterPrefixToMapKey:boolean = this.nonEmptyFacetSpecification(searchableFacetSpec);
        if (addFilterPrefixToMapKey)
            titleLabelStoryModifier = "filtered";

        this.totalStoriesFound = 0; // typically is reassigned later with a service subscription

        var sortField:string = ""; // empty string will result in no sort field being used
        var sortInDescendingOrder: boolean = false; // actually will be ignored with an empty sortField

        if (this.globalState.StorySearchSortingPreference >= 0 && this.storySearchSortFields && this.globalState.StorySearchSortingPreference < this.storySearchSortFields.length) {
            sortField = this.storySearchSortFields[this.globalState.StorySearchSortingPreference].sortField;
            sortInDescendingOrder = this.storySearchSortFields[this.globalState.StorySearchSortingPreference].sortInDescendingOrder;
        }

        this.textSearchService.getTextSearch(this.myCurrentQuery, this.myCurrentInterviewYearRangeFilter, this.myCurrentSearchParentBiographyID,
            this.myCurrentSearchTitleOnlyFlag, this.myCurrentSearchTranscriptOnlyFlag, givenPage, givenPageSize,
            searchableFacetSpec.genderFacetSpec, searchableFacetSpec.birthDecadeFacetSpec, searchableFacetSpec.makerFacetSpec,
            searchableFacetSpec.jobFacetSpec, searchableFacetSpec.regionUSStateFacetSpec, searchableFacetSpec.organizationFacetSpec,
            searchableFacetSpec.namedDecadeFacetSpec, searchableFacetSpec.namedYearFacetSpec, sortField, sortInDescendingOrder)
          .pipe(takeUntil(this.ngUnsubscribe)).subscribe(retSet => {
            this.globalState.matchSetContext = retSet; // others may check for scoring terms, match character offsets to scoring terms, etc.
            this.myStoryList = retSet.stories;
            if (this.myStoryList != null) {
                this.totalStoriesFound = retSet.count;

                // Only bother with possibly setting a search context for non-empty results (even if filtering is why results are empty).
                if (this.myCurrentSearchTranscriptOnlyFlag || !this.myCurrentSearchTitleOnlyFlag)
                    // search is not just to title, and so by definition (if both flags false) includes transcript
                    this.transcriptQueryContext = this.globalState.cleanedQueryRouterParameter(this.myCurrentQuery); // make sure + (or %2B) does not mess up the URI which will have this query piece listed
                else
                    this.transcriptQueryContext = null;
            }
            else {
                this.totalStoriesFound = 0;
                this.transcriptQueryContext = null;
            }
            this.initializeUSStateCounts(addFilterPrefixToMapKey);

            titleLabelSuffix = this.suffixForTitleLabel();

            this.isSortableSet = true; // allow sort interface on the text-search result set
            this.calcTitleAndEnablePaging(givenPage, givenPageSize, titleLabelStoryModifier, titleLabelSuffix);

            this.processFacetsFromService(this.totalStoriesFound, retSet.facets, searchableFacetSpec);

            this.myCurrentTitleForTextSearchPending = false;
            // Finally, focus can be set because we have our context and content.
            this.setFocusAsNeeded();
            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
          });
    }

    private readableStringForInterviewYearRange(): string {
        // Use this.myCurrentInterviewYearRangeFilter to determine a readable interview date range.  If not possible, return "".
        var retVal: string = "";
        if (this.myCurrentInterviewYearRangeFilter && this.myCurrentInterviewYearRangeFilter.length == 9 && this.myCurrentInterviewYearRangeFilter[4] == "-") {
            // Have xxxx-xxxx as expected.  If each xxxx parses to a valid date, output an appropriate string.
            var earlyYear: number = 0;
            var lateYear: number = 0;
            var workString: string = this.myCurrentInterviewYearRangeFilter.substring(0, 4);
            if (!isNaN(+workString)) {
                earlyYear = +workString;
                workString = this.myCurrentInterviewYearRangeFilter.substring(5, 9);
                if (!isNaN(+workString)) {
                    lateYear = +workString;
                    if (lateYear == earlyYear)
                        retVal = "in " + earlyYear;
                    else {
                        if (earlyYear >= this.minYearAllowed) {
                            // NOTE:  We invest one call, new Data().getYear(), to pretty up the display of the interview date range.
                            var currentYear: number = new Date().getFullYear();
                            if (lateYear == currentYear)
                                retVal = "in or after " + earlyYear;
                            else
                                retVal = "between " + earlyYear + " and " + lateYear;
                        }
                        else
                            retVal = "in or before " + lateYear;
                    }
                }
            }
        }

        return retVal;
    }

    private nonEmptyFacetSpecification(givenFacetSpecifier: SearchableFacetSpecifier): boolean {
        return (givenFacetSpecifier != null && (givenFacetSpecifier.genderFacetSpec.length > 0 || givenFacetSpecifier.makerFacetSpec.length > 0 ||
              givenFacetSpecifier.jobFacetSpec.length > 0 || givenFacetSpecifier.birthDecadeFacetSpec.length > 0 ||
              givenFacetSpecifier.regionUSStateFacetSpec.length != 0 || givenFacetSpecifier.organizationFacetSpec.length != 0 ||
              givenFacetSpecifier.namedDecadeFacetSpec.length != 0 || givenFacetSpecifier.namedYearFacetSpec.length != 0));
    }

    private processFacetsFromService(totalCount: number, returnedFacets: Nullable<StoryFacets>, givenFacetSpec: Nullable<SearchableFacetSpecifier>) {
        var i: number;

        for (i = 0; i < StoryFilterFamilyTypeCount; i++)
            this.facetFamilies[i].facets = []; // start off with empty facets across all families

        this.activeFacets = [];
        if (returnedFacets === null)
            return; // nothing else to do
        if (givenFacetSpec === null)
            return; // nothing else to do)

        var oneFacet: FacetDetail;
        // Handle gender; be picky and allow only one gender in genderFacetSpec, "F" or "M", to be recognized:
        for (i = 0; i < returnedFacets.gender.length; i++) {
            if (returnedFacets.gender[i].value == "F") {
                oneFacet = new FacetDetail();
                oneFacet.value = this.globalState.FEMALE_MARKER;
                oneFacet.ID = this.globalState.FEMALE_ID;
                oneFacet.count = returnedFacets.gender[i].count;
                if (givenFacetSpec.genderFacetSpec == "F") oneFacet.active = true;
                if (this.facetFamilies[StoryFilterFamilyType.Gender].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                    this.facetFamilies[StoryFilterFamilyType.Gender].facets.push(oneFacet);
            }
            else if (returnedFacets.gender[i].value == "M") {
                oneFacet = new FacetDetail();
                oneFacet.value = this.globalState.MALE_MARKER;
                oneFacet.ID = this.globalState.MALE_ID;
                oneFacet.count = returnedFacets.gender[i].count;
                if (givenFacetSpec.genderFacetSpec == "M") oneFacet.active = true;
                if (this.facetFamilies[StoryFilterFamilyType.Gender].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                    this.facetFamilies[StoryFilterFamilyType.Gender].facets.push(oneFacet);
            }
        }
        // Handle maker:
        var makerIDsInFilter: string[] = givenFacetSpec.makerFacetSpec.split(",");
        for (i = 0; i < returnedFacets.makerCategories.length; i++) {
            oneFacet = new FacetDetail();
            oneFacet.ID = returnedFacets.makerCategories[i].value;
            oneFacet.count = returnedFacets.makerCategories[i].count;
            oneFacet.value = this.historyMakerService.getMaker(oneFacet.ID); // value is the readable string
            if (makerIDsInFilter.indexOf(oneFacet.ID.toString()) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.Category].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                this.facetFamilies[StoryFilterFamilyType.Category].facets.push(oneFacet);
        }
        // Handle job type:
        var jobIDsInFilter: string[] = givenFacetSpec.jobFacetSpec.split(",");
        for (i = 0; i < returnedFacets.occupationTypes.length; i++) {
            oneFacet = new FacetDetail();
            oneFacet.ID = returnedFacets.occupationTypes[i].value;
            oneFacet.count = returnedFacets.occupationTypes[i].count;
            oneFacet.value = this.historyMakerService.getJobType(oneFacet.ID); // value is the readable string
            if (jobIDsInFilter.indexOf(oneFacet.ID.toString()) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.JobType].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                this.facetFamilies[StoryFilterFamilyType.JobType].facets.push(oneFacet);
        }
        // Handle birth decade:
        var birthDecadesInFilter: string[] = givenFacetSpec.birthDecadeFacetSpec.split(",");
        for (i = 0; i < returnedFacets.birthYear.length; i++) {
            oneFacet = new FacetDetail();
            oneFacet.ID = returnedFacets.birthYear[i].value.toString();
            oneFacet.count = returnedFacets.birthYear[i].count;
            oneFacet.value = "Born in " + returnedFacets.birthYear[i].value + "s"; // value is "Born in " and then the year value with "s" at end to convey a decade, e.g., Born in 1950s for 1950 value
            if (birthDecadesInFilter.indexOf(oneFacet.ID.toString()) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets.push(oneFacet);
        }
        // Handle region (U.S. state), and also use this information to initialize this.USStateDistribution.count values across the regions (50 states plus DC)
        var regionCount: number[] = [];
        for (i = 0; i <= 51; i++)
            regionCount.push(0); // slot 0 is "unknown", then 51 for 50 states plus DC
        var regionUSStateIDsInFilter: string[] = givenFacetSpec.regionUSStateFacetSpec.split(",");
        var numericIndexForMap: number;
        for (i = 0; i < returnedFacets.entityStates.length; i++) {
            oneFacet = new FacetDetail();
            oneFacet.count = returnedFacets.entityStates[i].count;
            oneFacet.ID = returnedFacets.entityStates[i].value; // two-letter code e.g., NY or PA or DC
            oneFacet.value = this.globalState.NameForUSState(oneFacet.ID); // use Pennsylvania instead of PA
            numericIndexForMap = this.globalState.MapIndexForUSState(oneFacet.ID);
            regionCount[numericIndexForMap] = oneFacet.count;

            if (regionUSStateIDsInFilter.indexOf(oneFacet.ID) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.StateInStory].facets && this.facetFamilies[StoryFilterFamilyType.StateInStory].facets.length < this.MAX_REGION_US_STATES_TO_SHOW_IN_FILTER_AREA)
                this.facetFamilies[StoryFilterFamilyType.StateInStory].facets.push(oneFacet);
        }
        if (this.USStateDistribution) {
            this.USStateDistribution.keyEntitySetCount = totalCount;
            this.USStateDistribution.count = regionCount;
            this.USStateDistribution.regionIDsAlreadyInFilter = givenFacetSpec.regionUSStateFacetSpec.trim();
        }

        // Handle organization, but only keep as a facet if at least 2+ stories name the organization.  This assumes
        // returnedFacets.entityOrganizations sorted by descending count values.
        const MINIMUM_STORY_COUNT_FOR_ORGANIZATION_KEEPER:number = 2;
        var orgsInFilter: string[] = givenFacetSpec.organizationFacetSpec.split(",");
        for (i = 0; i < returnedFacets.entityOrganizations.length && returnedFacets.entityOrganizations[i].count >= MINIMUM_STORY_COUNT_FOR_ORGANIZATION_KEEPER; i++) {
            oneFacet = new FacetDetail();
            oneFacet.ID = returnedFacets.entityOrganizations[i].value;
            oneFacet.count = returnedFacets.entityOrganizations[i].count;
            oneFacet.value = this.historyMakerService.getOrganizationName(oneFacet.ID); // value is the readable string
            if (orgsInFilter.indexOf(oneFacet.ID) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.Organization].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                this.facetFamilies[StoryFilterFamilyType.Organization].facets.push(oneFacet);
        }
        // Handle namedDecade (a decade reference/name in the story):
        var namedDecadesInFilter: string[] = givenFacetSpec.namedDecadeFacetSpec.split(",");
        for (i = 0; i < returnedFacets.entityDecades.length; i++) {
            oneFacet = new FacetDetail();
            oneFacet.ID = returnedFacets.entityDecades[i].value.toString(); // ID is the decade as is, e.g., 1950, so make an ID "1950"
            oneFacet.count = returnedFacets.entityDecades[i].count;
            oneFacet.value = returnedFacets.entityDecades[i].value + "s"; // value is the year value with "s" at end to convey a decade, e.g., 1950s for 1950 value
            if (namedDecadesInFilter.indexOf(oneFacet.ID.toString()) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.DecadeInStory].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                this.facetFamilies[StoryFilterFamilyType.DecadeInStory].facets.push(oneFacet);
        }
        // Handle namedYear (a year reference/name in the story):
        var namedYearsInFilter: string[] = givenFacetSpec.namedYearFacetSpec.split(",");
        for (i = 0; i < returnedFacets.entityYears.length; i++) {
            oneFacet = new FacetDetail();
            oneFacet.ID = returnedFacets.entityYears[i].value.toString(); // ID is the year as is, e.g., 1961
            oneFacet.count = returnedFacets.entityYears[i].count;
            oneFacet.value = returnedFacets.entityYears[i].value.toString(); // value is the year as is, e.g., "1961" for 1961
            if (namedYearsInFilter.indexOf(oneFacet.ID.toString()) !== -1)
                oneFacet.active = true;
            if (this.facetFamilies[StoryFilterFamilyType.YearInStory].facets) // will always succeed since we start off with empty facet lists [] across all, but put in to reduce typescript warnings
                this.facetFamilies[StoryFilterFamilyType.YearInStory].facets.push(oneFacet);
        }

        if (this.nonEmptyFacetSpecification(givenFacetSpec))
            this.updateActiveFacetsToMatchFilter(givenFacetSpec.genderFacetSpec, givenFacetSpec.makerFacetSpec, givenFacetSpec.jobFacetSpec,
              givenFacetSpec.birthDecadeFacetSpec, givenFacetSpec.regionUSStateFacetSpec, givenFacetSpec.organizationFacetSpec,
              givenFacetSpec.namedDecadeFacetSpec, givenFacetSpec.namedYearFacetSpec);
    }

    private getTagSearchResultsPage(givenPage: number, givenPageSize: number) {
        var tagIDsToSearch: Nullable<string> = this.myCurrentQuery;
        var titleLabelStoryModifier: string = "";
        this.totalStoriesFound = 0; // service call fills this in after results fetched

        var searchableFacetSpec: SearchableFacetSpecifier = this.computeFacetArguments(this.myCurrentFilterSpec);
        var addFilterPrefixToMapKey:boolean = this.nonEmptyFacetSpecification(searchableFacetSpec);
        if (addFilterPrefixToMapKey)
            titleLabelStoryModifier = "filtered ";
        titleLabelStoryModifier += "tagged";

        this.titleForStorySet = "Searching... (in progress)";
        this.screenReaderSummaryTitle = "ScienceMaker Story Set, Search Pending";

        var sortField:string = ""; // empty string will result in no sort field being used
        var sortInDescendingOrder: boolean = false; // actually will be ignored with an empty sortField

        if (this.storySearchSortFields && this.globalState.StorySearchSortingPreference >= 0 && this.globalState.StorySearchSortingPreference < this.storySearchSortFields.length) {
            sortField = this.storySearchSortFields[this.globalState.StorySearchSortingPreference].sortField;
            sortInDescendingOrder = this.storySearchSortFields[this.globalState.StorySearchSortingPreference].sortInDescendingOrder;
        }

        this.tagService.getTags().pipe(takeUntil(this.ngUnsubscribe))
            .subscribe(loadedTagTree => { // need to have tag tree loaded in order to be sure tag IDs/tag names are loaded
                if (tagIDsToSearch && tagIDsToSearch.length > 0) {
                  var confirmedTagsToSearch: string = tagIDsToSearch;
                  this.tagService.getTagSearch(confirmedTagsToSearch, givenPage, givenPageSize,
                        searchableFacetSpec.genderFacetSpec, searchableFacetSpec.birthDecadeFacetSpec, searchableFacetSpec.makerFacetSpec,
                        searchableFacetSpec.jobFacetSpec, searchableFacetSpec.regionUSStateFacetSpec, searchableFacetSpec.organizationFacetSpec,
                        searchableFacetSpec.namedDecadeFacetSpec, searchableFacetSpec.namedYearFacetSpec, sortField, sortInDescendingOrder)
                        .pipe(takeUntil(this.ngUnsubscribe)).subscribe(retSet => {
                            this.globalState.matchSetContext = retSet; // others may check for scoring terms, match character offsets to scoring terms, etc.
                            this.myStoryList = retSet.stories;
                            if (this.myStoryList != null) {
                                this.totalStoriesFound = retSet.count;
                            }
                            else {
                                this.totalStoriesFound = 0;
                            }
                            this.initializeUSStateCounts(addFilterPrefixToMapKey);

                            this.isSortableSet = true; // allow sort interface on the tag-search result set
                            this.calcTitleAndEnablePaging(givenPage, givenPageSize, titleLabelStoryModifier, " with tags: " + this.tagService.getTagNames(confirmedTagsToSearch));

                            this.processFacetsFromService(this.totalStoriesFound, retSet.facets, searchableFacetSpec);
                            // Finally, focus can be set because we have our context and content.
                            this.setFocusAsNeeded();
                            this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
                        });
                }
                else {
                    this.myCurrentQuery = null;
                    this.setInterfaceForEmptyStorySet(givenPageSize, "No stories found (unknown tag IDs).");
                    this.changeDetectorRef.markForCheck(); // trigger UI update in Angular 21 zoneless world
                }
            });
    }

    // Set interface for empty results.  If no improvedTitle is given, use "No stories found." as the title.
    private setInterfaceForEmptyStorySet(givenPageSize: number, improvedTitle: string) {
        this.myStoryList = [];
        this.initializeUSStateCounts(false);
        this.processFacetsFromService(0, null, null);

        if (!this.showingMyClipsSet) {
            if (improvedTitle == null || improvedTitle.length == 0)
                this.titleForStorySet = "No stories found.";
            else
                this.titleForStorySet = improvedTitle;
            this.screenReaderSummaryTitle = "Empty story set";
        }
        // NOTE: At request of our accessibility expert, a descriptive browser title is preferred over a shorter name without paging details,
        // such as "ScienceMaker Story Set", so use the detailed title with suffix indicating "ScienceMaker Story Set".
        this.titleManagerService.setTitle(this.titleForStorySet + " | ScienceMaker Story Set");
        this.liveAnnouncer.announce(this.titleForStorySet); // NOTE: using LiveAnnouncer rather than aria-live tag on a heading element

        this.needToggleDetails = false;

        this.myCurrentPage = 1;
        this.myCurrentPageSize = givenPageSize;
        this.myModelledPageSize = givenPageSize;
        this.SetPagingInterface(false, false);
        // Finally, focus can be set because we have our context and content.
        this.setFocusAsNeeded();
    }

    private initTitleForPage() {
        // Helper function to assign to this.titleForStorySet and this.screenReaderSummaryTitle when paging info is to be reported,
        // i.e., it is assumed that this.viewStateSignal() != ViewState.AsMap so that paging matters.
        // Two approaches for title: if paging matters, we look at a page of results only, so put page info in title.
        // But, for map, look at ALL the results, so do not put page info in title.

        // Also, via accessibility review, simplify if this is My Clips (this.showingMyClipsSet).
        if (this.viewStateSignal() == ViewState.AsMap) {
            if (this.showingMyClipsSet) {
                this.titleForStorySet = "Map view of My Clips";
                this.screenReaderSummaryTitle = "Map view of My Clips";
            }
            else if (this.totalStoriesFound > 0) {
                this.titleForStorySet = "Map view of " + this.totalStoriesFound + " " + this.fullResultSetTitleSuffix;
                this.screenReaderSummaryTitle = "Map view of " + this.fullResultSetTitleSuffix;
            }
            else {
                this.titleForStorySet = "Map view featuring 0 stories";
                this.screenReaderSummaryTitle = "Map view of 0 stories";
            }
        }
        else {
            var countReturned: number;
            var totalPages: number = Math.ceil(this.totalStoriesFound / this.myCurrentPageSize);

            if (this.myStoryList != null && this.myStoryList.length > 0)
                countReturned = this.myStoryList.length;
            else
                countReturned = 0;

            if (countReturned == 0) {
                if (this.myCurrentPage != 1) {
                    if (this.showingMyClipsSet)
                        this.titleForStorySet = "Nothing in My Clips for page " + this.myCurrentPage + " (" + this.myCurrentPageSize + " per page)";
                    else
                        this.titleForStorySet = "No stories for page " + this.myCurrentPage + " (" + this.myCurrentPageSize + " per page)";
                }
                else {
                    if (this.showingMyClipsSet)
                        this.titleForStorySet = "My Clips";
                    else
                        this.titleForStorySet = "No results for " + this.fullResultSetTitleSuffix;
                }
                if (this.showingMyClipsSet)
                    this.screenReaderSummaryTitle = "My Clips";
                else
                    this.screenReaderSummaryTitle = "Empty ScienceMaker Story Set";
            }
            else {
                if (this.totalStoriesFound > this.myCurrentPage * this.myCurrentPageSize) {
                    this.titleForStorySet = this.totalStoriesFound + " " + this.fullResultSetTitleSuffix + ", page " + this.myCurrentPage + " of " + totalPages;
                } else {
                    // Perhaps everything fits on first page (count <= page size).  If so, don't tack on ", page 1 of 1"
                    if (this.myCurrentPage == 1) {
                        this.titleForStorySet = this.totalStoriesFound + " " + this.fullResultSetTitleSuffix;
                    }
                    else { // everything does NOT fit on last page of results, but it is true that there is no next page.  Show ", page X of Y"
                        this.titleForStorySet = this.totalStoriesFound + " " + this.fullResultSetTitleSuffix + ", page " + this.myCurrentPage + " of " + totalPages;
                    }
                }
                if (this.showingMyClipsSet)
                    this.screenReaderSummaryTitle = "My Clips";
                else
                    this.screenReaderSummaryTitle = "ScienceMaker Story Set";
            }
        }

        // NOTE: At request of our accessibility expert, a descriptive browser title is preferred over a shorter name without paging details,
        // such as "ScienceMaker Story Set", so use the detailed title with suffix indicating "ScienceMaker Story Set"
        // (despite some users wanting a short simple title).
        this.titleManagerService.setTitle(this.titleForStorySet + " | ScienceMaker Story Set");
        this.liveAnnouncer.announce(this.titleForStorySet); // NOTE: using LiveAnnouncer rather than aria-live tag on a heading element
    }

    // Set the page title based on given parameters.
    // Also cache the page information in myCurrentPage and myCurrentPageSize.
    // Assumes this.totalStoriesFound set by caller.
    private calcTitleAndEnablePaging(givenPage: number, givenPageSize: number,
          extraAdjectiveForStories: string, suffixForTitleEnd: string) {
        this.myCurrentPage = givenPage;
        this.myCurrentPageSize = givenPageSize;
        this.myModelledPageSize = givenPageSize;
        var modifierForStories: string;
        var totalPages: number = Math.ceil(this.totalStoriesFound / givenPageSize);

        if (this.totalStoriesFound <= 0) {
            this.pages = [];
            this.lastPageInSet = 0;
        }
        else { // Provide numbers for pagination
            this.lastPageInSet = totalPages;
            if (totalPages <= 10 || givenPage <= 6){
                this.pages = [];
                for(let i = 1; i < 10; i++) {
                    if (i <= totalPages) {
                        this.pages.push(i);
                    }
                }
            }
            else {
                // paginate 1 backward
                if(givenPage <= this.pages[5] && this.pages[0] !== 1) {
                    this.pages = this.pages.map( function(value) {
                        return value - 1;
                    } );
                }
                // paginate 1 forward
                else if(givenPage >= this.pages[6] && this.pages.indexOf(totalPages) == -1) {
                    this.pages = this.pages.map( function(value) {
                        return value + 1;
                    } );
                }
                else {
                    this.pages = [];
                    if(givenPage + 8 >= totalPages) {
                        for(let i = totalPages; i > totalPages - 8; i--) {
                            this.pages.unshift(i);
                        }
                        // Removes values of 0 or below from pages array
                        this.pages = this.pages.filter(function(x){ return x > 0 });
                    }
                    else {
                        for(let i = givenPage; i < givenPage + 8; i++) {
                            if (i !== totalPages) {
                                this.pages.push(i);
                            }
                        }
                    }
                }
            }
        }

        if (extraAdjectiveForStories == null || extraAdjectiveForStories.length == 0)
            modifierForStories = "";
        else
            modifierForStories = extraAdjectiveForStories + " "; // add space separator at end

        // NOTE: Depending on this.myType, this.totalStoriesFoundSuffix will be of the form "X Stories" or "X Stories Found" with X a count and modifier perhaps.
        // NOTE: For a TextSearch with wildcard query of match everything, i.e., query is "*", do NOT tack on the "Found" because everything is returned by definition of match-all.
        var storiesTotalSuffix: string = ""; // default (as when an ID list is given) to no extra suffix, i.e., just X Stories
        if ((this.myType == StorySetType.TextSearch && this.myCurrentQuery != "*") || this.myType == StorySetType.TagSearch || this.myType == StorySetType.BiographyCollection)
            storiesTotalSuffix = " Found";

        // Perhaps the given suffix suffixForTitleEnd is empty.  If not, though, prepend a space to it, unless it starts with ", "
        // as do some already-formatted title suffixes.
        var suffixForTitleEndToUse:string = "";
        var temp:string = suffixForTitleEnd.trim();
        if (temp.length > 0) {
            if (temp.startsWith(", "))
                suffixForTitleEndToUse = temp; // do not prepend space before a ", ..." suffix
            else
                suffixForTitleEndToUse = " " + temp; // do prepend a space for all other cases
        }

        // NOTE: fullResultSetTitleSuffix needed when we switch from cardView or textView to the map view of all results instead of a page of results
        if (this.totalStoriesFound == 1)
            this.fullResultSetTitleSuffix = modifierForStories + "story" + suffixForTitleEndToUse;
        else
            this.fullResultSetTitleSuffix = modifierForStories + "stories" + suffixForTitleEndToUse;

        this.initTitleForPage();

        // Set paging based on page size, total count, current page.
        if (this.totalStoriesFound > 0) {
            this.SetPagingInterface((givenPage > 1), (this.totalStoriesFound > givenPage * givenPageSize));
        }
        else { // No stories, perhaps because caller asked for page 1000 of result set that only has 20 pages....
            this.SetPagingInterface((givenPage != 1), false);
        }
        if (this.totalStoriesFound == 1)
            this.totalStoriesFoundSuffix = "1 Story" + storiesTotalSuffix;
        else
            this.totalStoriesFoundSuffix = this.totalStoriesFound.toLocaleString() + " Stories" + storiesTotalSuffix;
    }

    private updateActiveFacetsToMatchFilter(genderFacetSpec: string, makerFacetSpec: string, jobFacetSpec: string,
      birthDecadeFacetSpec: string, regionUSStateFacetSpec: string, organizationFacetSpec: string, namedDecadeFacetSpec: string, namedYearFacetSpec: string) {
        // Update activeFacets to match the specification from the input parameters to this function.
        // Order is as we want it in renderer for listing UI for these active entries:
        // Category; Gender; U.S. State; Organization; Decade; Year; Job; Decade of Birth
        // Since items are put into activeFacets in this order in this call, there is no need
        // to use the helper function insertIntoProperPlaceNewActiveFacetItem from within updateActiveFacetsToMatchFilter.
        this.activeFacets = [];

        var oneFacet: StoryFacetWithFamily;
        var i: number;
        var itemInCSVList: string[];
        var j: number;
        var valueToUse: string;
        var IDToCheck: string;

        // First: Category
        if (makerFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.Category].facets) {
            itemInCSVList = makerFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.Category].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.Category].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.Category].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.Category;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
        // Second: Gender.  NOTE: Be picky: allow only a single gender facet specification:
        if (genderFacetSpec != null && genderFacetSpec.length == 1) {
            if (genderFacetSpec == "M") {
                oneFacet = new StoryFacetWithFamily();
                oneFacet.setID = StoryFilterFamilyType.Gender;
                oneFacet.ID = this.globalState.MALE_ID;
                oneFacet.value = this.globalState.MALE_MARKER;
                this.activeFacets.push(oneFacet);
            }
            else if (genderFacetSpec == "F") {
                oneFacet = new StoryFacetWithFamily();
                oneFacet.setID = StoryFilterFamilyType.Gender;
                oneFacet.ID = this.globalState.FEMALE_ID;
                oneFacet.value = this.globalState.FEMALE_MARKER;
                this.activeFacets.push(oneFacet);
            }
        }
        // Third, U.S. State
        if (regionUSStateFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.StateInStory].facets) {
            itemInCSVList = regionUSStateFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.StateInStory].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.StateInStory].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.StateInStory].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.StateInStory;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
        // Fourth: Organization
        if (organizationFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.Organization].facets) {
            itemInCSVList = organizationFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.Organization].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.Organization].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.Organization].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.Organization;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
        // Fifth: decade in story
        if (namedDecadeFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.DecadeInStory].facets) {
            itemInCSVList = namedDecadeFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.DecadeInStory].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.DecadeInStory].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.DecadeInStory].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.DecadeInStory;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
        // Sixth: year in story
        if (namedYearFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.YearInStory].facets) {
            itemInCSVList = namedYearFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.YearInStory].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.YearInStory].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.YearInStory].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.YearInStory;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
        // Seventh: job in story
        if (jobFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.JobType].facets) {
            itemInCSVList = jobFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.JobType].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.JobType].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.JobType].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.JobType;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
        // Eighth: decade of birth
        if (birthDecadeFacetSpec != null && this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets) {
            itemInCSVList = birthDecadeFacetSpec.split(",");
            for (i = 0; i < itemInCSVList.length; i++) {
                IDToCheck = itemInCSVList[i];
                valueToUse = "";
                for (j = 0; j < this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets.length; j++) {
                    if (this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets[j].ID == IDToCheck) {
                        valueToUse = this.facetFamilies[StoryFilterFamilyType.DecadeOfBirth].facets[j].value;
                        break;
                    }
                }
                if (valueToUse != "") {
                    oneFacet = new StoryFacetWithFamily();
                    oneFacet.setID = StoryFilterFamilyType.DecadeOfBirth;
                    oneFacet.ID = IDToCheck;
                    oneFacet.value = valueToUse;
                    this.activeFacets.push(oneFacet);
                }
            }
        }
    }

    private insertIntoProperPlaceNewActiveFacetItem(givenNewFacet: StoryFacetWithFamily) {
        // Update activeFacets such that all categories are together, then all gender,
        // then all birth decade, etc., rather than last added always goes to end of list.
        // Order is as we want it in renderer for listing UI for these active entries:
        // Category; Gender; U.S. State; Organization; Decade; Year; Job; Decade of Birth

        // Logic: Look for where item should go.  If there are none of the item's set there yet, put it in as first.
        // If there are some of the set, put it to the end of the set.
        var insertionPoint: number = 0;
        var indexSoFar: number = 0;
        // Walk to the end of any Category entries
        while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.Category)
            indexSoFar++;
        if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.Category) {
            // Keep moving in the list, now past any Gender already listed.
            while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.Gender)
                indexSoFar++;

            if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.Gender) {
                // Keep moving in the list, now past any U.S. State already listed.
                while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.StateInStory)
                    indexSoFar++;

                if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.StateInStory) {
                    // Keep moving in the list, now past any Organization already listed.
                    while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.Organization)
                        indexSoFar++;

                    if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.Organization) {
                        // Keep moving in the list, now past any Decade in Story already listed.
                        while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.DecadeInStory)
                            indexSoFar++;

                        if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.DecadeInStory) {
                            // Keep moving in the list, now past any Year in Story already listed.
                            while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.YearInStory)
                                indexSoFar++;

                            if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.YearInStory) {
                                // Keep moving in the list, now past any Job already listed.
                                while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.JobType)
                                    indexSoFar++;

                                if (indexSoFar < this.activeFacets.length && givenNewFacet.setID != StoryFilterFamilyType.JobType) {
                                    // Keep moving in the list, now past any decade of birth listed.  As this is always the last type listed
                                    // based on comment above, simply move now to the end of the list.
                                    indexSoFar = this.activeFacets.length;
                                    // FYI, this is the same as doing:
                                    // while (indexSoFar < this.activeFacets.length && this.activeFacets[indexSoFar].setID == StoryFilterFamilyType.DecadeOfBirth)
                                    //    indexSoFar++;
                                }
                            }
                        }
                    }
                }
            }
        }
        this.activeFacets.splice(insertionPoint, 0, givenNewFacet); // put newly added facet in where it belongs
    }

    private SetPagingInterface(goBackPageOK: boolean, goFwdPageOK: boolean) {
        this.needPrevPage = goBackPageOK;
        this.needNextPage = goFwdPageOK;
    }

    private navigationParametersForContext(isFilterForcedUpdate: boolean, pageToLoad: number, pageSize: number): Record<string, string | number> {
        var moreParams: Record<string, string | number> = {};

        // NOTE: filter-forced-update, ffu, is a new parameter added to force a contents refresh because the filter changed contents or
        // became empty and so regardless of any other changes, a contents refresh is demanded (by setting the ffu parameter).
        if (isFilterForcedUpdate)
        moreParams['ffu'] = "1";

        // Take care of some other typical arguments like page, page size, etc.
        moreParams['pg'] = pageToLoad;
        moreParams['pgS'] = pageSize;
        var filterSpecInPlay: string = this.specStringFromActiveFacets();
        if (filterSpecInPlay.length > 0) {
          moreParams['spec'] = filterSpecInPlay;

            // NOTE:  if we are forcing the update, given that we are DOING and not CLEARING filter(s), then also update tracking,
            // flagged by setting a 'ut' parameter to 1.
            if (isFilterForcedUpdate)
                moreParams['ut'] = "1";
        }

        if (this.showingFilterMenu)
            moreParams['menu'] = "1";

        var currentView: ViewState = this.viewStateSignal();
        if (currentView == ViewState.AsText)
            moreParams['tv'] = "1";
        else if (currentView == ViewState.AsMap)
            moreParams['mv'] = "1"; // map view, i.e., 'mv'
        // else no parameters for the default of AsGrid view 

        // Based on this.myType and other context variables, set parameters used for routing/navigation.
        if (this.myType != null) {

            // !!!TBD!!! TODO: revisit this code and similar routing "wiring up" in story.component.ts and elsewhere, to reduce details known across all component pages.
            if (this.myType == StorySetType.TextSearch) {
                if (this.myCurrentQuery != null) {
                    // NOTE:  since query is not null, cleanedQueryRouterParameter should not be null, either, but make the check explicit to reduce typescript warnings.
                    var cleanedQuery: Nullable<string> = this.globalState.cleanedQueryRouterParameter(this.myCurrentQuery);
                    if (cleanedQuery != null) {
                        moreParams['q'] = cleanedQuery;
                        if (this.myCurrentSearchTitleOnlyFlag)
                            moreParams['sT'] = "1";
                        else
                            moreParams['sT'] = "0";
                        if (this.myCurrentSearchTranscriptOnlyFlag)
                            moreParams['sS'] = "1";
                        else
                            moreParams['sS'] = "0";
                        if (this.myCurrentSearchParentBiographyID != this.globalState.NOTHING_CHOSEN &&
                        this.myCurrentSearchParentAccession != this.globalState.NO_ACCESSION_CHOSEN) {
                            moreParams['ip'] = this.myCurrentSearchParentBiographyID;
                            moreParams['ia'] = this.myCurrentSearchParentAccession;
                        }
                        if (this.myCurrentInterviewYearRangeFilter != null && this.myCurrentInterviewYearRangeFilter.length > 0)
                            moreParams['iy'] = this.myCurrentInterviewYearRangeFilter;
                    }
                }
            }
            else if (this.myType == StorySetType.TagSearch) {
                if (this.myCurrentQuery != null) {
                    // NOTE:  since query is not null, cleanedQueryRouterParameter should not be null, either, but make the check explicit to reduce typescript warnings.
                    var cleanedQuery: Nullable<string> = this.globalState.cleanedQueryRouterParameter(this.myCurrentQuery);
                    if (cleanedQuery != null) 
                        moreParams['q'] = cleanedQuery;
                }
            }
            else if (this.myType == StorySetType.GivenIDSet) {
                if (this.givenIDList.length > 0)
                    moreParams['IDList'] = this.givenIDList;
                if (this.givenIDListTitle.length > 0)
                    moreParams['ListTitle'] = this.givenIDListTitle;
            }
            // NOTE: for this.myType == StorySetType.MyClipsSet, make use of playlist-manager.service to restore the "my clips" set.

            if (this.myCurrentStorySearchSorting)
                moreParams['so'] = this.myCurrentStorySearchSorting;
        }
        return moreParams;
    }

    private setStorySearchSortFieldOptions() {
        var listOfSortFields = [];
        listOfSortFields.push(new StorySearchSortField(0, "Relevance", "", false));
        listOfSortFields.push(new StorySearchSortField(1, "Oldest Interview", "interviewDate", false));
        listOfSortFields.push(new StorySearchSortField(2, "Latest Interview", "interviewDate", true));
        this.storySearchSortFields = listOfSortFields;
    }

    updateStorySearchSorting(newSortingPreference: number): boolean {
        var isLegalChangeInSortSelection: boolean = false;
        // Returns true iff new sorting preference is legal and different from what is currently used.
        if (this.storySearchSortFields && newSortingPreference >= 0 && newSortingPreference < this.storySearchSortFields.length) {
            // Legal value.  Check if different.
            if (newSortingPreference != this.globalState.StorySearchSortingPreference) {
                isLegalChangeInSortSelection = true;
                this.globalState.StorySearchSortingPreference = newSortingPreference;
            }
        }
        return isLegalChangeInSortSelection;
    }

    setStorySearchSortingAndDoTheSort() {
        // NOTE: this call is tied to the model of this.myCurrentStorySearchSorting changing.
        // So, pass myCurrentStorySearchSorting to updateBioSearchSorting:
        if (this.updateStorySearchSorting(this.myCurrentStorySearchSorting)) // only re-route if sorting setting changes
            this.routeToPage(1, true); // go to first page of "new" page of results and force update (since this.globalState.StorySearchSortingPreference
                                              // changed via updateBioSearchSorting right before routeToPage)
    }

    setStoryPageSize() {
        // NOTE: we are using this.myModelledPageSize as model for value being passed in here, with this function
        // called whenever a newly posted (perhaps repeated) value is given for this.myModelledPageSize.
        var needContentsRefresh:boolean = false;
        var newVal:number = this.myModelledPageSize;
        if (newVal > 0) { // only consider positive values
            this.globalState.StoryPageSize = newVal;
            if (this.myCurrentPageSize != newVal) {
                if (this.myCurrentPageSize < newVal )
                    // If we are to show MORE content, see if we have more to show.
                    needContentsRefresh = (this.totalStoriesFound > this.myCurrentPageSize);
                else
                    // If we are to show LESS content, see if we have some that will be cropped.
                    needContentsRefresh = (this.totalStoriesFound >= newVal);
                this.myCurrentPageSize = newVal;
                if (needContentsRefresh)
                    this.routeToPage(1, true); // go to first page of "new" page that changes amount of shown content
            }
        }
    }

    goBackPage() {
        if (this.needPrevPage) {
            // Accessibility special case: if we go back via go-back button from page 2 to page 1, there will be no
            // go-back button shown on page one.  Set the focus instead to the page 1 button in this special case.
            if (this.myCurrentPage == 2)
                this.pending_focusOnPageOneButton = true;
            this.routeToPage(this.myCurrentPage - 1, false);
        }
    }

    goFwdPage() {
        if (this.needNextPage) {
            // Accessibility special case: if we go forward via go-fwd button from page N-1 to page N penultimate page, there will be no
            // go-fwd button shown on last page.  Set the focus instead to the page N button in this special case.
            if (this.myCurrentPage + 1 == this.lastPageInSet)
                this.pending_focusOnFinalPageButton = true;
            this.routeToPage(this.myCurrentPage + 1, false);
        }
    }

    goToPage(pageVal: number) {
        if (pageVal != this.myCurrentPage)
            this.routeToPage(pageVal, false);
    }

    private routeToPage(newPageIdentifier: number, filterPageSortPageSizeEtcForcedUpdate: boolean) {
        if (this.viewStateSignal() != ViewState.AsMap) {
            // Only if we are NOT in AsMap (map view) will page fetching actually take place.
            this.titleForStorySet = "Fetching Page " + newPageIdentifier + "... (in progress)";
            this.screenReaderSummaryTitle = "ScienceMaker Story Set, Page Fetch Pending";
            this.titleManagerService.setTitle(this.screenReaderSummaryTitle);
        }

        // Accumulate routing parameters specifying filter specification, page information, etc.
        this.setOptionsAndRouteToPage(filterPageSortPageSizeEtcForcedUpdate, newPageIdentifier,
          this.myCurrentPageSize, false, -1, StoryFilterFamilyType.None, "", false, false, false);
    }

    private setOptionsAndRouteToPage(isFilterForcedUpdate: boolean, pageToLoad: number, pageSize: number,
      isClearActionFromRemoveFilterButton: boolean, whichRemoveFilterButtonToFocus: number,
      focusWithinFilterFamily: StoryFilterFamilyType, focusValueWithinFilterFamily: string,
      focusOnCloseOutFilterInterface: boolean, focusOnOpenUpFilterInterface: boolean, focusIntoMapRegionList: boolean) {
      // OLD: just storySetTypeIndicator: StorySetType, newPageIdentifier: number, isFilterPageSortSizeEtcForcedUpdate: boolean for routeToPage!!!TBD!!!

        // Set up focus flags so that after routing we set focus to appropriate element.
        this.pending_storyFilterFamily = focusWithinFilterFamily;
        this.pending_storyFilterValue = focusValueWithinFilterFamily;
        this.pending_focusOnCloseFilterButton = focusOnCloseOutFilterInterface;
        this.pending_focusOnOpenFilterButton = focusOnOpenUpFilterInterface;
        this.pending_focusIntoMapRegionList = focusIntoMapRegionList;

        if (isClearActionFromRemoveFilterButton) {
            // Focus will be to a remaining remove-filter button in the proper order, or to the first shown filter family.
            if (this.activeFacets.length > 0)
                this.pending_removeFilterButtonIndicator = whichRemoveFilterButtonToFocus; // trust selection given
            else {
                // from accessibility experts: when last remove focus button is exercised, set the focus on the first
                // focus family listed
                this.pending_focusToFirstShownFilterFamily = true;
            }
        }
        else
            this.pending_removeFilterButtonIndicator = -1; // signal not relevant because of !isClearActionFromRemoveFilterButton

        // NOTE: within navigationParametersForContext is where this.specStringFromActiveFacets() is called to set a spec value:
        var moreOptions:Record<string, string | number> = this.navigationParametersForContext(isFilterForcedUpdate, pageToLoad, pageSize);

        // Make sure all signals are cleared regarding focus.  Any new focus decisions are made based on pending flags,
        // not signal flags, so simplify bookkeeping and just have all signals cleared before routing.
        this.clearSignalsForCurrentFocusSetting();
        this.router.navigate(['/stories', this.myType, moreOptions]);
    }

    private clearSignalsForCurrentFocusSetting() {
        this.signalFocusToStoryID = this.globalState.NOTHING_CHOSEN;
        this.signalFocusToPageOne = false;
        this.signalFocusToFinalPage = false;
        this.signalFocusToCloseFilterButton = false;
        this.signalFocusToOpenFilterButton = false;
        this.signalFocusToTitle = false;
        this.signalFocusToRemoveFilterButtonIndicator = -1;
        for (var i = 0; i < StoryFilterFamilyTypeCount; i++) {
            this.facetFamilies[i].signalItemToFocus = "";
            this.facetFamilies[i].signalFocusToFamilyParent = false;
        }
    }

    private specStringFromActiveFacets(): string {
        var filterSpec: string;
        var makerFacetSpec: string = "";
        var genderFacetSpec: string = "";
        var regionUSStateSpec: string = "";
        var organizationSpec: string = "";
        var namedDecadeFacetSpec: string = "";
        var namedYearFacetSpec: string = "";
        var jobFacetSpec: string = "";
        var birthDecadeFacetSpec: string = "";

        for (var i = 0; i < this.activeFacets.length; i++) {
            switch (this.activeFacets[i].setID) {
                case StoryFilterFamilyType.Category:
                    makerFacetSpec = makerFacetSpec + this.activeFacets[i].ID + ",";
                    break;
                case StoryFilterFamilyType.Gender:
                    // NOTE: difference in logic here: enforcing ONE gender facet, rather than a list
                    if (this.activeFacets[i].ID == this.globalState.FEMALE_ID)
                        genderFacetSpec = "F";
                    else if (this.activeFacets[i].ID == this.globalState.MALE_ID)
                        genderFacetSpec = "M";
                    break;
                case StoryFilterFamilyType.StateInStory:
                    regionUSStateSpec = regionUSStateSpec + this.activeFacets[i].ID + ",";
                    break;
                case StoryFilterFamilyType.Organization:
                    organizationSpec = organizationSpec + this.activeFacets[i].ID + ",";
                    break;
                case StoryFilterFamilyType.DecadeInStory:
                    namedDecadeFacetSpec = namedDecadeFacetSpec + this.activeFacets[i].ID + ",";
                    break;
                case StoryFilterFamilyType.YearInStory:
                    namedYearFacetSpec = namedYearFacetSpec + this.activeFacets[i].ID + ",";
                    break;
                case StoryFilterFamilyType.JobType:
                    jobFacetSpec = jobFacetSpec + this.activeFacets[i].ID + ",";
                    break;
                case StoryFilterFamilyType.DecadeOfBirth:
                    birthDecadeFacetSpec = birthDecadeFacetSpec + this.activeFacets[i].ID + ",";
                    break;
            }
        }

        // Take off extraneous ending commas for the list specs (aside from genderFacetSpec):
        if (makerFacetSpec.length > 0)
            makerFacetSpec = makerFacetSpec.substring(0, makerFacetSpec.length - 1);
        if (regionUSStateSpec.length > 0)
            regionUSStateSpec = regionUSStateSpec.substring(0, regionUSStateSpec.length - 1);
        if (organizationSpec.length > 0)
            organizationSpec = organizationSpec.substring(0, organizationSpec.length - 1);
        if (namedDecadeFacetSpec.length > 0)
            namedDecadeFacetSpec = namedDecadeFacetSpec.substring(0, namedDecadeFacetSpec.length - 1);
        if (namedYearFacetSpec.length > 0)
            namedYearFacetSpec = namedYearFacetSpec.substring(0, namedYearFacetSpec.length - 1);
        if (jobFacetSpec.length > 0)
            jobFacetSpec = jobFacetSpec.substring(0, jobFacetSpec.length - 1);
        if (birthDecadeFacetSpec.length > 0)
            birthDecadeFacetSpec = birthDecadeFacetSpec.substring(0, birthDecadeFacetSpec.length - 1);

        if (genderFacetSpec == "" && makerFacetSpec == "" && jobFacetSpec == "" && birthDecadeFacetSpec == "" &&
          regionUSStateSpec == "" && organizationSpec == "" && namedDecadeFacetSpec == "" && namedYearFacetSpec == "")
            filterSpec = "";
        else
            filterSpec = genderFacetSpec + "-" + makerFacetSpec + "-" + jobFacetSpec + "-" + birthDecadeFacetSpec + "-" +
              regionUSStateSpec + "-" + organizationSpec + "-" + namedDecadeFacetSpec + "-" + namedYearFacetSpec;
        return filterSpec;
    }

    clearActiveFacetChoice(facetSetOwningTheClear: StoryFilterFamilyType, facetIDToClear: string,
      isClearActionFromRemoveFilterButton: boolean, itemClearedFromMapActions: boolean) {
        // NOTE: purpose of isClearActionFromRemoveFilterButton: communicate that after the facet is cleared
        // focus is to return to the remove-buttons list (if isClearActionFromRemoveFilterButton) or to the
        // facet set where a toggle action happened to turn back off a facet (if !isClearActionFromRemoveFilterButton)
        if (facetSetOwningTheClear == StoryFilterFamilyType.None)
            return; // nothing to do for "none"

        var facetCleared: boolean = false;
        var facetValueToClear: string = "";
        var itemClearedOrder: number = 0; // which item was cleared
        for (var i = 0; i < this.activeFacets.length; i++) {
            if (this.activeFacets[i].setID == facetSetOwningTheClear &&
              facetIDToClear == this.activeFacets[i].ID) {
                itemClearedOrder = i; // used to set focus back to i'th (or last) item in remaining activeFacets list
                                      // if and only if isClearActionFromRemoveFilterButton
                facetValueToClear = this.activeFacets[i].value;
                this.activeFacets.splice(i, 1);
                facetCleared = true;
                break;
            }
        }
        if (facetCleared) {
            this.processClearedFilter(isClearActionFromRemoveFilterButton, itemClearedOrder,
              facetSetOwningTheClear, facetValueToClear, itemClearedFromMapActions);
        }
    }

    toggleActiveFacetChoice(facetSetOwningTheToggle: StoryFilterFamilyType, chosenFacet: FacetDetail) {
        // If active, then clear it; if not active, make active.
        var itemAlreadyChosen: boolean = false;
        var chosenFacetID: string = chosenFacet.ID;
        var chosenFacetValue: string = chosenFacet.value;

        for (var i = 0; i < this.activeFacets.length; i++) {
            if (this.activeFacets[i].setID == facetSetOwningTheToggle &&
              this.activeFacets[i].ID == chosenFacetID) {
                itemAlreadyChosen = true;
                chosenFacet.active = false;
                // Note with third parameter isClearActionFromRemoveFilterButton as false
                // that this action is coming from a toggle handler:
                this.clearActiveFacetChoice(facetSetOwningTheToggle, chosenFacetID, false, false);
                break;
            }
        }
        if (!itemAlreadyChosen) {
            var oneFacet: StoryFacetWithFamily = new StoryFacetWithFamily();
            oneFacet.setID = facetSetOwningTheToggle;
            oneFacet.ID = chosenFacetID;
            oneFacet.value = chosenFacetValue;
            chosenFacet.active = true;
            this.insertIntoProperPlaceNewActiveFacetItem(oneFacet);
            this.processUpdatedFilter(facetSetOwningTheToggle, chosenFacetValue, false);
        }
    }

    filterOnUSMapRegion(chosenUSMapRegionID: string, isClearAction: boolean) {
        // If given region is already picked and !isClearAction, do nothing.
        // If given region not already picked and isClearAction, do nothing.
        // Else, filter on it.  NOTE: this is DIFFERENT behavior from toggleActiveFacetChoice()
        // because callers are deciding more nuanced "toggle" logic (since a click on a map region only turns on, never clears).
        var itemAlreadyChosen: boolean = false;
        for (var i = 0; i < this.activeFacets.length; i++) {
            if (this.activeFacets[i].setID == StoryFilterFamilyType.StateInStory &&
              this.activeFacets[i].ID == chosenUSMapRegionID) {
                itemAlreadyChosen = true;
                break;
            }
        }
        if (itemAlreadyChosen && isClearAction) { // clear this action
            // Note with third parameter isClearActionFromRemoveFilterButton as false
            // that this action is coming from a toggle handler:
            this.clearActiveFacetChoice(StoryFilterFamilyType.StateInStory, chosenUSMapRegionID, false, true);
        }
        else if (!itemAlreadyChosen && !isClearAction) { // set this action     
            var oneFacet: StoryFacetWithFamily = new StoryFacetWithFamily();
            oneFacet.setID = StoryFilterFamilyType.StateInStory;
            oneFacet.ID = chosenUSMapRegionID;
            oneFacet.value = this.globalState.NameForUSState(chosenUSMapRegionID); // e.g., get "Hawaii" from "HI"
            this.insertIntoProperPlaceNewActiveFacetItem(oneFacet);
            this.processUpdatedFilter(StoryFilterFamilyType.StateInStory, oneFacet.value, true);
        }
    }

    clearFilters() {// CLears both data state and updates the UI accordingly.
        this.activeFacets = [];
        this.processUpdatedFilter(StoryFilterFamilyType.None, "", false);
    }

    appendedCountToValue(givenValue: string, givenCount: number): string {
        return givenValue + ", " + givenCount;
    }

    hasActiveFacet():boolean {
        return this.activeFacets && this.activeFacets.length > 0;
    }

    private processClearedFilter(isClearActionFromRemoveFilterButton: boolean, whichRemoveFilterButtonToFocus: number,
      focusWithinFilterFamily: StoryFilterFamilyType, focusValueWithinFilterFamily: string, focusIntoMapRegionList: boolean) {
        if (this.activeFacets.length > 0) {
            this.titleForStorySet = "Fetching Filtered Page 1... (in progress)";
            this.screenReaderSummaryTitle = "ScienceMaker Story Set, Results Pending";
            this.titleManagerService.setTitle(this.screenReaderSummaryTitle);
            // Fold in filter spec, too, which will happen with call to this.specStringFromActiveFacets() within this.setOptionsAndRouteToPage().
        }
        else {
            // Special case: we just removed the last remaining filter, i.e., there are no filters left.
            this.titleForStorySet = "Fetching Page 1... (in progress)";
            this.screenReaderSummaryTitle = "ScienceMaker Story Set, Results Pending";
            this.titleManagerService.setTitle(this.screenReaderSummaryTitle);
        }
        this.setOptionsAndRouteToPage(true, 1, this.myCurrentPageSize,
          isClearActionFromRemoveFilterButton, whichRemoveFilterButtonToFocus,
          focusWithinFilterFamily, focusValueWithinFilterFamily, false, false, focusIntoMapRegionList);
    }

    private processUpdatedFilter(focusWithinFilterFamily: StoryFilterFamilyType, focusValueWithinFilterFamily: string, focusIntoMapRegionList: boolean) {
        // Do the filtering by calling the router with an updated spec argument, returning to page 1 of the newly filtered set:
        this.titleForStorySet = "Fetching Filtered Page 1... (in progress)";
        this.screenReaderSummaryTitle = "Fetching Filtered Page 1";
        this.titleManagerService.setTitle("ScienceMaker Story Set, Results Pending");

        // Accumulate routing parameters specifying filter specification, page information, etc.
        this.setOptionsAndRouteToPage(true, 1, this.myCurrentPageSize,
          false, -1, focusWithinFilterFamily, focusValueWithinFilterFamily, false, false, focusIntoMapRegionList);
    }

    openPickFilterMenu() {
        this.showingFilterMenu = true;
        // NOTE:  To allow bookmarking the shown filter setting immediately, must have a call to setOptionsAndRouteToPage here.
        // That call has been improved to not do extra work (besides adding in a routing parameter that showingFilterMenu is true).
        // NOTE: on refresh of the route the button to close out the pick filter menu should get the focus since the
        // button that was focused to get this action will no longer be part of the rendering.
        this.setOptionsAndRouteToPage(false, this.myCurrentPage, this.myCurrentPageSize,
          false, -1, StoryFilterFamilyType.None, "", true, false, false);
    }

    closePickFilterMenu() {
        this.showingFilterMenu = false;
        // With filter menu closed, the possible route argument of menu=1 no longer holds.
        // Reload the route (which because of !this.showingFilterMenu will not have the menu=1 tacked into the route).
        // NOTE: on refresh of the route the button to open the pick filter menu should get the focus since the
        // button that was focused to get this action will no longer be part of the rendering.
        this.setOptionsAndRouteToPage(false, this.myCurrentPage, this.myCurrentPageSize,
          false, -1, StoryFilterFamilyType.None, "", false, true, false);
    }

    copyIntoMyClips() {
      // Add in all of this.myStoryList in order into My Clips (of course if there already, don't add again)
      if (this.myStoryList)
        this.playlistManagerService.appendToMyClips(this.myStoryList);
    }
}
