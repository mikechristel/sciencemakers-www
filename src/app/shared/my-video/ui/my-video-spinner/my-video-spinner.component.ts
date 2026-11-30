import { AfterViewInit, Component, OnDestroy, Renderer2, inject, input, ChangeDetectionStrategy } from "@angular/core";

import { EventHandler } from "../../interfaces/event-handler.interface";
import { EventService } from "../../services/event.service";


// CREDIT: https://github.com/nkoehler/mat-video/blob/master/projects/mat-video/src/lib/ui/mat-video-spinner/mat-video-spinner.component.ts
@Component({
    selector: "my-video-spinner",
    templateUrl: "./my-video-spinner.component.html",
    styleUrls: [
        "./my-video-spinner.component.scss"
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: []
})
export class MyVideoSpinnerComponent implements AfterViewInit, OnDestroy {
  private renderer = inject(Renderer2);
  private evt = inject(EventService);

  readonly video = input<HTMLVideoElement>();

  videoBuffering = false;

  private events: EventHandler[] = [];

  ngAfterViewInit(): void {
    this.events = [
      { element: this.video(), name: "loadstart", callback: event => (this.videoBuffering = true), dispose: null },
      { element: this.video(), name: "loadedmetadata", callback: event => (this.videoBuffering = false), dispose: null },
      { element: this.video(), name: "playing", callback: event => (this.videoBuffering = false), dispose: null },
      { element: this.video(), name: "waiting", callback: event => (this.videoBuffering = true), dispose: null },
      { element: this.video(), name: "durationchange", callback: event => (this.videoBuffering = true), dispose: null }
    ];

    const videoElement = this.video();
    if (videoElement != null)
        videoElement.onloadeddata = () => (this.videoBuffering = false);

    this.evt.addEvents(this.renderer, this.events);
  }

  ngOnDestroy(): void {
    const videoElement = this.video();
    if (videoElement != null)
        videoElement.onloadeddata = null;

    this.evt.removeEvents(this.events);
  }
}
